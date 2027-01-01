const { z } = require("zod");
const {
  canEdit,
  canRestore,
  findBill,
  getHistory,
  addExpense,
  editExpense,
  deleteExpense,
  restoreExpense,
} = require("../services/expenses");
const { getAllMembers, getPeople } = require("../services/groups");
const {
  text,
  requestId,
  amount,
  memberId,
  plainDate,
  note,
  sendInputError,
} = require("../lib/input");
const { getLeftIds } = require("../lib/leftPeople");
const { toPublicExpense, toPublicHistory } = require("../lib/publicExpense");
const { toPublicGroup } = require("../lib/publicGroup");
const { toPublicMember, toPublicMerged } = require("../lib/publicMember");

// ---------- What the browser may send ----------

const MAX_PEOPLE = 50;

const weight = z
  .int("Please enter the number of shares.")
  .min(1, "A person needs at least 1 share.")
  .max(100, "A person can have at most 100 shares.");

// A list of 1 to 50 people, and nobody can be in it twice.
const peopleList = (fields, emptyMessage) =>
  z
    .array(z.object(fields, emptyMessage), emptyMessage)
    .min(1, emptyMessage)
    .max(MAX_PEOPLE, `A bill can have at most ${MAX_PEOPLE} people.`)
    .refine(
      (people) => new Set(people.map((person) => person.memberId)).size === people.length,
      "The same person is on this bill twice.",
    );

const splitPeople = (fields) => peopleList(fields, "Please choose who shares this bill.");

const billFields = z.object({
  title: text(60, "Please enter a title.", "The title can have at most 60 characters."),
  date: plainDate,
  note,
  amount,
  payers: peopleList({ memberId, amount }, "Please choose who paid."),
});

// Each split type needs different fields. zod removes every field that is not written
// here, so shares that the browser calculated never reach our code.
const billInput = z.discriminatedUnion(
  "splitType",
  [
    billFields.extend({ splitType: z.literal("equal"), people: splitPeople({ memberId }) }),
    billFields.extend({ splitType: z.literal("shares"), people: splitPeople({ memberId, weight }) }),
    billFields.extend({ splitType: z.literal("exact"), people: splitPeople({ memberId, amount }) }),
    billFields.extend({ splitType: z.literal("treat") }),
  ],
  "Please choose how to split the bill.",
);

const NO_BILL = "Please send the bill.";
const addInput = z.object({ requestId }, NO_BILL).and(billInput);
const editInput = z
  .object({ version: z.int("Please send the version of the bill.") }, NO_BILL)
  .and(billInput);

// ---------- Routes ----------

// The bill as this member may see it.
async function forMe({ group, member }, expense) {
  const leftIds = getLeftIds(await getAllMembers(group._id));
  return toPublicExpense(expense, canEdit(group, member, expense, leftIds));
}

// Some errors also bring the saved bill, so the page can show it. Other errors go on.
async function sendBillError(req, res, error) {
  if (!error.expense) throw error;
  const { status, code, message, expense } = error;
  res.status(status).json({ error: { code, message }, expense: await forMe(req, expense) });
}

// Everything the page of one bill needs. Also for a deleted bill and in a closed group.
async function getExpense(req, res) {
  const { group, member } = req;
  const expense = await findBill(group, req.params.expenseId);
  const [people, history] = await Promise.all([
    getPeople(group, member, { expenses: [expense] }),
    getHistory(expense),
  ]);
  const leftIds = getLeftIds(people.all);
  res.json({
    group: toPublicGroup(group),
    myMemberId: member.id,
    members: people.members.map(toPublicMember),
    formerMembers: people.formerMembers.map(toPublicMember),
    mergedMembers: people.mergedMembers.map(toPublicMerged),
    expense: {
      ...toPublicExpense(expense, canEdit(group, member, expense, leftIds)),
      splitSeed: expense.splitSeed, // the edit page needs it to show the same shares
      deletedAt: expense.deletedAt,
      canRestore: canRestore(group, member, expense, leftIds),
    },
    history: history.map(toPublicHistory),
  });
}

async function postExpense(req, res) {
  const input = addInput.safeParse(req.body);
  if (!input.success) return sendInputError(res, input);

  try {
    const { expense, isNew } = await addExpense(req.group, req.member, input.data);
    res.status(isNew ? 201 : 200).json({ expense: await forMe(req, expense) });
  } catch (error) {
    await sendBillError(req, res, error); // ALREADY_SAVED
  }
}

async function patchExpense(req, res) {
  const input = editInput.safeParse(req.body);
  if (!input.success) return sendInputError(res, input);

  try {
    const { expenseId } = req.params;
    const expense = await editExpense(req.group, req.member, expenseId, input.data);
    res.json({ expense: await forMe(req, expense) });
  } catch (error) {
    await sendBillError(req, res, error); // EDIT_CONFLICT
  }
}

async function removeExpense(req, res) {
  const expense = await deleteExpense(req.group, req.member, req.params.expenseId);
  res.json({ expense: await forMe(req, expense) });
}

async function postRestore(req, res) {
  const expense = await restoreExpense(req.group, req.member, req.params.expenseId);
  res.json({ expense: await forMe(req, expense) });
}

module.exports = { getExpense, postExpense, patchExpense, removeExpense, postRestore };
