const { z } = require("zod");
const {
  MAX_PEOPLE,
  createGroup,
  addMember,
  changeGroup,
  deleteGroup,
  getAllMembers,
  findMyMembers,
  getMyGroups,
} = require("../services/groups");
const { getBalances, getIsAllSquare } = require("../services/balances");
const { resetLink, disconnectMember } = require("../services/join");
const {
  canEdit,
  getExpenses,
  getDeletedExpenses,
  countExpenses,
} = require("../services/expenses");
const { getPayments } = require("../services/payments");
const { getLastNewsAt } = require("../services/activity");
const { text, myName, requestId, sendInputError } = require("../lib/input");
const { suggestPayments } = require("../lib/money");
const { canConfirm, canCancel } = require("../lib/paymentRules");
const { toPublicExpense } = require("../lib/publicExpense");
const { toPublicGroup } = require("../lib/publicGroup");
const { toPublicMember } = require("../lib/publicMember");
const { toPublicPayment } = require("../lib/publicPayment");

// ---------- What the browser may send ----------

const personName = text(
  40,
  "Please enter a name for each person.",
  "A person's name can have at most 40 characters.",
);

const groupName = text(
  60,
  "Please enter a group name.",
  "The group name can have at most 60 characters.",
);

const createGroupInput = z.object(
  {
    requestId: requestId.optional(),
    name: groupName,
    myName,
    people: z
      .array(personName, "Please send the people as a list of names.")
      .max(MAX_PEOPLE - 1, `A group can have at most ${MAX_PEOPLE} people.`), // and me
  },
  "Please enter a group name, your name and the people.",
);

// { name } or { status }, one of them at a time.
const ONE_CHANGE = "Please send a new name, or the status active or closed.";
const changeGroupInput = z
  .object(
    { name: groupName.optional(), status: z.enum(["active", "closed"], ONE_CHANGE).optional() },
    ONE_CHANGE,
  )
  .refine(({ name, status }) => (name === undefined) !== (status === undefined), ONE_CHANGE);

const addMemberInput = z.object({ name: personName }, "Please enter a name.");

// ---------- What we show to the browser ----------

// Everything the group page needs. We pick the fields one by one, so inviteToken is never sent.
async function readGroup(group, me) {
  const [expenses, deletedExpenses, nextSplitSeed, payments] = await Promise.all([
    getExpenses(group._id),
    getDeletedExpenses(group._id),
    countExpenses(group._id),
    getPayments(group._id),
  ]);
  // After the bills and payments: then everybody who is in one of them is also in this list.
  const allMembers = await getAllMembers(group._id);
  const balances = getBalances(allMembers, expenses, payments);

  return {
    group: toPublicGroup(group),
    myMemberId: me.id,
    members: allMembers.filter((member) => member.status === "active").map(toPublicMember),
    // Also people who left, because their balance can still be open.
    balances: allMembers.map(({ id }) => ({ memberId: id, amount: balances[id] })),
    // Who should pay whom now. Never saved, because every bill and payment can change it.
    suggestedPayments: suggestPayments(balances),
    isAllSquare: getIsAllSquare(allMembers, expenses, payments, balances),
    totalSpent: expenses.reduce((sum, expense) => sum + expense.amount, 0),
    expenses: expenses.map((expense) => toPublicExpense(expense, canEdit(group, me, expense))),
    deletedExpenses: deletedExpenses.map(({ id, title, amount, deletedAt }) => ({
      id,
      title,
      amount,
      deletedAt,
    })),
    payments: payments.map((payment) =>
      toPublicPayment(payment, {
        canConfirm: canConfirm(group, me, payment),
        canCancel: canCancel(group, me, payment),
      }),
    ),
    nextSplitSeed, // the page needs it to show the same shares as the server
  };
}

// ---------- Routes ----------

async function postGroup(req, res) {
  const input = createGroupInput.safeParse(req.body);
  if (!input.success) return sendInputError(res, input);

  const { group, me, isNew } = await createGroup(req.user, input.data);
  res.status(isNew ? 201 : 200).json(await readGroup(group, me));
}

async function listGroups(req, res) {
  const myMembers = await findMyMembers(req.user);
  const [groups, lastNewsAt] = await Promise.all([getMyGroups(myMembers), getLastNewsAt(myMembers)]);
  const sum = (amounts) => amounts.reduce((total, amount) => total + amount, 0);
  const balances = groups.map((one) => one.myBalance);
  res.json({
    // Two separate sums. Getting money in one group does not pay what I owe in another.
    youGet: sum(balances.filter((amount) => amount > 0)),
    youOwe: -sum(balances.filter((amount) => amount < 0)), // sent as an amount above 0
    lastNewsAt, // when somebody else did something for the last time, or null
    groups: groups.map(({ group, memberCount, myBalance, toConfirm, lastBillAt }) => ({
      id: group.id,
      name: group.name,
      status: group.status,
      memberCount,
      myBalance,
      toConfirm, // how many payments wait for my answer
      lastBillAt,
    })),
  });
}

async function getGroup(req, res) {
  res.json(await readGroup(req.group, req.member));
}

async function patchGroup(req, res) {
  const input = changeGroupInput.safeParse(req.body);
  if (!input.success) return sendInputError(res, input);

  const group = await changeGroup(req.group, req.member, input.data);
  res.json({ group: toPublicGroup(group) });
}

async function removeGroup(req, res) {
  await deleteGroup(req.group, req.member);
  res.status(204).end(); // done, and there is nothing to send
}

async function postMember(req, res) {
  const input = addMemberInput.safeParse(req.body);
  if (!input.success) return sendInputError(res, input);

  const member = await addMember(req.group._id, req.member, input.data.name);
  res.status(201).json({ member: toPublicMember(member) });
}

// The secret part of the invite link. Every member can share it.
function getLink(req, res) {
  res.json({ token: req.group.inviteToken });
}

async function postLinkReset(req, res) {
  res.json({ token: await resetLink(req.group, req.member) });
}

async function postDisconnect(req, res) {
  const member = await disconnectMember(req.group._id, req.member, req.params.memberId);
  res.json({ member: toPublicMember(member) });
}

module.exports = {
  postGroup,
  listGroups,
  getGroup,
  patchGroup,
  removeGroup,
  postMember,
  getLink,
  postLinkReset,
  postDisconnect,
};
