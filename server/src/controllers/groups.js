const { z } = require("zod");
const { MAX_PEOPLE, createGroup, addMember, getMembers, getMyGroups } = require("../services/groups");
const { resetLink, disconnectMember } = require("../services/join");
const {
  canEdit,
  getExpenses,
  getDeletedExpenses,
  countExpenses,
} = require("../services/expenses");
const { text, myName, requestId, sendInputError } = require("../lib/input");
const { toPublicExpense } = require("../lib/publicExpense");
const { toPublicGroup } = require("../lib/publicGroup");
const { toPublicMember } = require("../lib/publicMember");

// ---------- What the browser may send ----------

const personName = text(
  40,
  "Please enter a name for each person.",
  "A person's name can have at most 40 characters.",
);

const createGroupInput = z.object(
  {
    requestId: requestId.optional(),
    name: text(60, "Please enter a group name.", "The group name can have at most 60 characters."),
    myName,
    people: z
      .array(personName, "Please send the people as a list of names.")
      .max(MAX_PEOPLE - 1, `A group can have at most ${MAX_PEOPLE} people.`), // and me
  },
  "Please enter a group name, your name and the people.",
);

const addMemberInput = z.object({ name: personName }, "Please enter a name.");

// ---------- What we show to the browser ----------

// Everything the group page needs. We pick the fields one by one, so inviteToken is never sent.
async function readGroup(group, me) {
  const [members, expenses, deletedExpenses, nextSplitSeed] = await Promise.all([
    getMembers(group._id),
    getExpenses(group._id),
    getDeletedExpenses(group._id),
    countExpenses(group._id),
  ]);
  return {
    group: toPublicGroup(group),
    myMemberId: me.id,
    members: members.map(toPublicMember),
    expenses: expenses.map((expense) => toPublicExpense(expense, canEdit(group, me, expense))),
    deletedExpenses: deletedExpenses.map(({ id, title, amount, deletedAt }) => ({
      id,
      title,
      amount,
      deletedAt,
    })),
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
  const groups = await getMyGroups(req.user);
  res.json({
    groups: groups.map(({ group, memberCount }) => ({
      id: group.id,
      name: group.name,
      status: group.status,
      memberCount,
    })),
  });
}

async function getGroup(req, res) {
  res.json(await readGroup(req.group, req.member));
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
  postMember,
  getLink,
  postLinkReset,
  postDisconnect,
};
