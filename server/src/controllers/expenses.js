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
const { getMembers } = require("../services/groups");
const formatTaka = require("../lib/formatTaka");
const { text, requestId, sendInputError } = require("../lib/input");
const { toPublicExpense, toPublicHistory } = require("../lib/publicExpense");
const { toPublicGroup } = require("../lib/publicGroup");
const { toPublicMember } = require("../lib/publicMember");

// ---------- What the browser may send ----------

const MAX_AMOUNT = 1000000000; // poisha. This is 1 crore taka.
const MAX_PEOPLE = 50;

const amount = z
  .int("Please enter an amount.")
  .min(1, "The amount must be more than 0.")
  .max(MAX_AMOUNT, `The amount can be at most ${formatTaka(MAX_AMOUNT)}.`);

const weight = z
  .int("Please enter the number of shares.")
  .min(1, "A person needs at least 1 share.")
  .max(100, "A person can have at most 100 shares.");

const memberId = z.string("Please choose people from the group.");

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
  date: z.iso.date("Please choose a real date."),
  note: z
    .string("The note must be text.")
    .trim()
    .max(200, "The note can have at most 200 characters.")
    .default(""),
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
const forMe = (req, expense) =>
  toPublicExpense(expense, canEdit(req.group, req.member, expense));

// Some errors also bring the saved bill, so the page can show it. Other errors go on.
function sendBillError(req, res, error) {
  if (!error.expense) throw error;
  const { status, code, message, expense } = error;
  res.status(status).json({ error: { code, message }, expense: forMe(req, expense) });
}

// Everything the page of one bill needs. Also for a deleted bill and in a closed group.
async function getExpense(req, res) {
  const { group, member } = req;
  const expense = await findBill(group, req.params.expenseId);
  const [members, history] = await Promise.all([getMembers(group._id), getHistory(expense)]);
  res.json({
    group: toPublicGroup(group),
    myMemberId: member.id,
    members: members.map(toPublicMember),
    expense: {
      ...forMe(req, expense),
      splitSeed: expense.splitSeed, // the edit page needs it to show the same shares
      deletedAt: expense.deletedAt,
      canRestore: canRestore(group, member, expense),
    },
    history: history.map(toPublicHistory),
  });
}

async function postExpense(req, res) {
  const input = addInput.safeParse(req.body);
  if (!input.success) return sendInputError(res, input);

  try {
    const { expense, isNew } = await addExpense(req.group, req.member, input.data);
    res.status(isNew ? 201 : 200).json({ expense: forMe(req, expense) });
  } catch (error) {
    sendBillError(req, res, error); // ALREADY_SAVED
  }
}

async function patchExpense(req, res) {
  const input = editInput.safeParse(req.body);
  if (!input.success) return sendInputError(res, input);

  try {
    const { expenseId } = req.params;
    const expense = await editExpense(req.group, req.member, expenseId, input.data);
    res.json({ expense: forMe(req, expense) });
  } catch (error) {
    sendBillError(req, res, error); // EDIT_CONFLICT
  }
}

async function removeExpense(req, res) {
  const expense = await deleteExpense(req.group, req.member, req.params.expenseId);
  res.json({ expense: forMe(req, expense) });
}

async function postRestore(req, res) {
  const expense = await restoreExpense(req.group, req.member, req.params.expenseId);
  res.json({ expense: forMe(req, expense) });
}

module.exports = { getExpense, postExpense, patchExpense, removeExpense, postRestore };
