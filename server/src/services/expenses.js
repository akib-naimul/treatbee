const mongoose = require("mongoose");
const Activity = require("../models/Activity");
const Expense = require("../models/Expense");
const RuleError = require("../lib/RuleError");
const formatTaka = require("../lib/formatTaka");
const { hasLeft, peopleOfBill } = require("../lib/leftPeople");
const { splitAmount } = require("../lib/money");
const {
  getMembers,
  checkIsHere,
  lockActiveGroup,
  checkNobodyLeft,
  saveActivity,
} = require("./groups");

const RESTORE_TIME = 30 * 24 * 60 * 60 * 1000; // 30 days
// A bill that was deleted before this moment cannot be restored any more.
const restoreLimit = () => new Date(Date.now() - RESTORE_TIME);
const CLOSED_MESSAGE = "This group is closed, so nobody can add or change bills now.";

// ---------- Checking a bill and calculating the shares ----------

// The amounts of these people must be exactly the amount of the bill.
function checkTotal(rows, total, code) {
  const sum = rows.reduce((all, row) => all + row.amount, 0);
  if (sum < total) throw new RuleError(400, code, `${formatTaka(total - sum)} is missing.`);
  if (sum > total) throw new RuleError(400, code, `${formatTaka(sum - total)} is too much.`);
}

// Put these people in the same order as the members of the group. The browser can send
// any order, but the same people must always give the same shares.
function inMemberOrder(members, people) {
  const rows = members
    .map((member) => people.find((person) => person.memberId === member.id))
    .filter((person) => person !== undefined);
  // Fewer rows? Then somebody is not an active member of this group.
  if (rows.length !== people.length) {
    throw new RuleError(400, "PERSON_NOT_IN_GROUP", "Someone on this bill is not in the group.");
  }
  return rows;
}

// "equal" is the same as "shares" where everybody has 1.
const withWeights = ({ splitType, people }) =>
  people.map(({ memberId, weight }) => ({ memberId, weight: splitType === "equal" ? 1 : weight }));

// Check what the user typed and calculate everybody's share. Used for a new bill and for
// an edit. The shares come only from here, never from the browser.
async function makeBill(groupId, input, splitSeed, session) {
  const { title, date, note, amount, splitType } = input;
  const members = await getMembers(groupId).session(session);

  const payers = inMemberOrder(members, input.payers);
  checkTotal(payers, amount, "PAYERS_WRONG_TOTAL");

  let splits;
  if (splitType === "treat") {
    splits = payers; // everybody's share is what they paid, so nobody owes anything
  } else if (splitType === "exact") {
    splits = inMemberOrder(members, input.people);
    checkTotal(splits, amount, "SPLIT_WRONG_TOTAL");
  } else {
    const people = inMemberOrder(members, withWeights(input));
    // splitAmount gives the people back in the same order, so we can add the weight again.
    splits = splitAmount(amount, people, splitSeed).map((share, i) => ({
      ...share,
      weight: people[i].weight,
    }));
  }
  return { title, date, note, amount, payers, splitType, splits };
}

// Is the saved bill the same as what the user sends now? We compare what the user typed,
// not the calculated shares, and the order of the people does not matter.
function isSameBill(saved, input) {
  const sameRows = (rows, others, field) =>
    rows.length === others.length &&
    rows.every((row) =>
      others.some((other) => row.memberId.equals(other.memberId) && row[field] === other[field]),
    );

  const sameFields = ["title", "date", "note", "amount", "splitType"].every(
    (field) => saved[field] === input[field],
  );
  if (!sameFields || !sameRows(saved.payers, input.payers, "amount")) return false;
  if (input.splitType === "treat") return true; // the shares are what the payers paid
  if (input.splitType === "exact") return sameRows(saved.splits, input.people, "amount");
  return sameRows(saved.splits, withWeights(input), "weight");
}

// The part of a bill that we save in the history.
function toHistory(expense) {
  const { title, date, note, amount, payers, splitType, splits } = expense.toObject();
  return { title, date, note, amount, payers, splitType, splits };
}

// ---------- Who may change a bill ----------

// The owner, the person who added the bill, and everybody who paid for it.
function mayChange(group, actor, expense) {
  return (
    group.ownerMemberId.equals(actor._id) ||
    expense.createdBy.equals(actor._id) ||
    expense.payers.some((payer) => payer.memberId.equals(actor._id))
  );
}

// In a closed group nobody can change a bill, and nobody can change a bill with somebody who
// left. `leftIds` comes from getLeftIds.
const canChange = (group, actor, expense, leftIds) =>
  group.status === "active" &&
  mayChange(group, actor, expense) &&
  !hasLeft(peopleOfBill(expense), leftIds);

// For the page: show "Edit" and "Delete"?
const canEdit = (group, actor, expense, leftIds) =>
  !expense.deletedAt && canChange(group, actor, expense, leftIds);

// For the page: show "Restore"?
const canRestore = (group, actor, expense, leftIds) =>
  expense.deletedAt !== null &&
  expense.deletedAt >= restoreLimit() &&
  canChange(group, actor, expense, leftIds);

// Find a bill of this group. It can be a deleted one.
async function findBill(group, expenseId, session = null) {
  const expense =
    mongoose.isValidObjectId(expenseId) &&
    (await Expense.findOne({ _id: expenseId, groupId: group._id }).session(session));
  if (!expense) throw notFound();
  return expense;
}

// The same, but only if I may change it.
async function findBillToChange(group, actor, expenseId, session) {
  const expense = await findBill(group, expenseId, session);
  if (!mayChange(group, actor, expense)) {
    await checkIsHere(actor, session); // maybe it is my bill, but my id is old after a merge
    throw new RuleError(
      403,
      "NOT_ALLOWED",
      "Only the person who added or paid this bill, or who takes care of the group, can change it.",
    );
  }
  return expense;
}

// Nobody else can change the group now, and this bill may change.
async function lockForBill(group, actor, expense, session) {
  await lockActiveGroup(group._id, actor, CLOSED_MESSAGE, session);
  await checkNobodyLeft(group._id, peopleOfBill(expense), "bill", session);
}

const notFound = () => new RuleError(404, "EXPENSE_NOT_FOUND", "We could not find this bill.");

// ---------- Reading and changing bills ----------

// The bills that are not deleted: newest date first, then newest added first.
function getExpenses(groupId) {
  return Expense.find({ groupId, deletedAt: null }).sort({ date: -1, createdAt: -1, _id: -1 });
}

// The bills that we can still restore, newest deleted first.
function getDeletedExpenses(groupId) {
  return Expense.find({ groupId, deletedAt: { $gte: restoreLimit() } }).sort({ deletedAt: -1 });
}

// Everything that happened to one bill, newest first.
function getHistory(expense) {
  return Activity.find({ groupId: expense.groupId, targetId: expense._id }).sort({
    createdAt: -1,
    _id: -1,
  });
}

// The number of bills in a group, also deleted ones. The next bill gets it as splitSeed. It is
// different for every bill, so each time another person gets the extra taka.
const countExpenses = (groupId, session = null) =>
  Expense.countDocuments({ groupId }).session(session);

// An error that also brings a bill. The controller sends it to the browser.
function billError(code, message, expense) {
  return Object.assign(new RuleError(409, code, message), { expense });
}

// All changes below work the same way. In one transaction:
// 1. find out if there is something to do, 2. lock the group, 3. save the bill and the history.
// If another request changes the group between 1 and 2, MongoDB runs the function again
// from the start. So what we read in step 1 is never old when we save.

// `isNew` is false if we saved this bill before, for example after a double tap.
function addExpense(group, actor, { requestId, ...input }) {
  return mongoose.connection.transaction(async (session) => {
    const saved = await Expense.findOne({ groupId: group._id, requestId }).session(session);
    if (saved && isSameBill(saved, input)) return { expense: saved, isNew: false };
    if (saved) {
      const message = "This bill was already saved before your last change.";
      throw billError("ALREADY_SAVED", message, saved);
    }

    await lockActiveGroup(group._id, actor, CLOSED_MESSAGE, session);
    const splitSeed = await countExpenses(group._id, session);
    const expense = new Expense({
      ...(await makeBill(group._id, input, splitSeed, session)),
      groupId: group._id,
      splitSeed,
      createdBy: actor._id,
      requestId,
    });
    await expense.save({ session });
    await saveExpenseActivity("expense_added", actor, expense, { after: toHistory(expense) }, session);
    return { expense, isNew: true };
  });
}

// `version` is the version of the bill that the user saw before the edit.
function editExpense(group, actor, expenseId, { version, ...input }) {
  return mongoose.connection.transaction(async (session) => {
    const expense = await findBillToChange(group, actor, expenseId, session);
    if (expense.deletedAt) throw notFound();
    // Nothing to change. For example, the same edit was saved before and only the answer got
    // lost. So trying again is not a conflict, and the history does not get a second line.
    if (isSameBill(expense, input)) return expense;
    await lockForBill(group, actor, expense, session);

    if (expense.version !== version) {
      const message = "Someone else changed this bill. Here is the newest version.";
      throw billError("EDIT_CONFLICT", message, expense);
    }

    const before = toHistory(expense);
    // The old splitSeed stays, so the extra taka does not move to another person.
    expense.set(await makeBill(group._id, input, expense.splitSeed, session));
    expense.version += 1;
    await expense.save({ session });
    const change = { before, after: toHistory(expense) };
    await saveExpenseActivity("expense_changed", actor, expense, change, session);
    return expense;
  });
}

// The bill is only hidden, so we can restore it.
function deleteExpense(group, actor, expenseId) {
  return mongoose.connection.transaction(async (session) => {
    const expense = await findBillToChange(group, actor, expenseId, session);
    if (expense.deletedAt) return expense; // already deleted
    await lockForBill(group, actor, expense, session);

    expense.deletedAt = new Date();
    await expense.save({ session });
    await saveExpenseActivity("expense_deleted", actor, expense, { before: toHistory(expense) }, session);
    return expense;
  });
}

function restoreExpense(group, actor, expenseId) {
  return mongoose.connection.transaction(async (session) => {
    const expense = await findBillToChange(group, actor, expenseId, session);
    if (!expense.deletedAt) return expense; // not deleted
    await lockForBill(group, actor, expense, session);

    if (expense.deletedAt < restoreLimit()) {
      throw new RuleError(409, "TOO_LATE", "You can restore a bill only for 30 days.");
    }
    expense.deletedAt = null;
    await expense.save({ session });
    await saveExpenseActivity("expense_restored", actor, expense, { after: toHistory(expense) }, session);
    return expense;
  });
}

// `change` is { before }, { after } or both.
function saveExpenseActivity(type, actor, expense, change, session) {
  return saveActivity(
    {
      groupId: expense.groupId,
      actorMemberId: actor._id,
      type,
      targetId: expense._id,
      ...change,
    },
    session,
  );
}

module.exports = {
  canEdit,
  canRestore,
  findBill,
  getExpenses,
  getDeletedExpenses,
  getHistory,
  countExpenses,
  addExpense,
  editExpense,
  deleteExpense,
  restoreExpense,
};
