const mongoose = require("mongoose");
const Expense = require("../models/Expense");
const Member = require("../models/Member");
const Settlement = require("../models/Settlement");
const RuleError = require("../lib/RuleError");
const {
  COUNTS,
  groupNotFound,
  findGroup,
  checkOwner,
  lockActiveGroup,
  saveActivity,
} = require("./groups");
const { findPerson } = require("./people");

// The same person is in the group twice, for example "Tanvir" from the list and "Tanvir R" who
// joined as a new person. We put both together. `keep` is the one whose name stays, and `old` is
// the other one. The balance of `keep` is then the sum of the two, and nobody else's changes.

// ---------- Who can be merged ----------

// Is it done already, for example after a double tap or a lost answer? Also yes if both were merged
// into the same third person after that.
const isMerged = (keep, old) =>
  old.status === "merged" &&
  (old.mergedInto.equals(keep._id) || old.mergedInto.equals(keep.mergedInto));

function checkCanMerge(keep, old) {
  for (const { name, status } of [keep, old]) {
    if (status === "merged") {
      const message = `${name} was already merged with another person.`;
      throw new RuleError(409, "ALREADY_MERGED", message);
    }
    if (status === "left") {
      const message = `${name} has left the group, so you cannot merge this person.`;
      throw new RuleError(409, "PERSON_LEFT", message);
    }
  }
  if (keep.userId && old.userId) {
    throw new RuleError(
      409,
      "BOTH_JOINED",
      `${keep.name} and ${old.name} have both joined, so you cannot merge them.`,
    );
  }
}

// ---------- Bills ----------

// The rows of a bill after the merge: [{ memberId, amount, weight }]. Two rows become one with both
// amounts. All other rows stay as they are: we never calculate shares again, because then somebody
// else could get another amount.
function mergeRows(rows, keep, old) {
  const keepRow = rows.find((row) => row.memberId.equals(keep._id));
  const oldRow = rows.find((row) => row.memberId.equals(old._id));
  if (!oldRow) return rows;
  if (!keepRow) return rows.map((row) => (row === oldRow ? { ...row, memberId: keep._id } : row));
  return rows
    .filter((row) => row !== oldRow)
    .map((row) => (row === keepRow ? { ...row, amount: row.amount + oldRow.amount } : row));
}

function mergeInBill(bill, keep, old) {
  const { payers, splits } = bill.toObject();
  bill.payers = mergeRows(payers, keep, old);

  const newSplits = mergeRows(splits, keep, old);
  const wereBothThere = newSplits.length < splits.length;
  if (wereBothThere && bill.splitType !== "treat") {
    // One person has two shares now, so it is not "equal" any more. "exact" keeps every amount.
    bill.splitType = "exact";
    bill.splits = newSplits
      .filter((row) => row.amount > 0) // an exact split has no rows with 0
      .map(({ memberId, amount }) => ({ memberId, amount })); // and no weights
  } else {
    bill.splits = newSplits;
  }

  if (bill.createdBy.equals(old._id)) bill.createdBy = keep._id;
  bill.version += 1; // who is editing this bill now gets a conflict
}

// Also deleted bills, because they can be restored. And also bills with somebody who left: the
// amount of that person stays the same.
async function mergeBills(groupId, keep, old, session) {
  const bills = await Expense.find({
    groupId,
    $or: [{ "payers.memberId": old._id }, { "splits.memberId": old._id }, { createdBy: old._id }],
  }).session(session);
  bills.forEach((bill) => mergeInBill(bill, keep, old));
  await Expense.bulkSave(bills, { session }); // all in one request
}

// ---------- Payments ----------

async function mergePayments(groupId, keep, old, session) {
  const between = [
    { from: keep._id, to: old._id },
    { from: old._id, to: keep._id },
  ];
  // Nobody can pay themselves. Both keep their ids here, so we still see what it was.
  await Settlement.updateMany(
    { groupId, $or: between, status: { $in: COUNTS } },
    { $set: { status: "cancelled" } },
    { session },
  );
  for (const field of ["from", "to", "recordedBy", "confirmedBy"]) {
    await Settlement.updateMany(
      { groupId, [field]: old._id, $nor: between },
      { $set: { [field]: keep._id } },
      { session },
    );
  }
}

// ---------- People ----------

async function mergeMembers(group, keep, old, session) {
  const userId = keep.userId || old.userId;
  const ownerIsOld = group.ownerMemberId.equals(old._id);

  // First take the user away from `old`: one user can never be two people in a group.
  old.set({ status: "merged", mergedInto: keep._id, userId: null });
  await old.save({ session });
  keep.userId = userId;
  await keep.save({ session });

  // Who was merged into `old` before belongs to `keep` now. So one step always finds the right one.
  await Member.updateMany(
    { groupId: group._id, mergedInto: old._id },
    { $set: { mergedInto: keep._id } },
    { session },
  );

  if (ownerIsOld) {
    group.ownerMemberId = keep._id;
    await group.save({ session });
  }
}

// ---------- Merge ----------

// Only for the owner. Everything is saved together, or nothing. Gives back the person who stays.
function mergePeople(groupId, actor, keepId, removeId) {
  return mongoose.connection.transaction(async (session) => {
    // Find me by my user. If I was merged myself a moment ago, for example with a double tap, I
    // have another id now.
    const me = await Member.findOne({ groupId, userId: actor.userId, status: "active" }).session(
      session,
    );
    if (!me) throw groupNotFound();
    checkOwner(await findGroup(groupId, me, session), me);

    const keep = await findPerson(groupId, keepId, session);
    const old = await findPerson(groupId, removeId, session);
    if (keep._id.equals(old._id)) {
      throw new RuleError(400, "SAME_PERSON", "Please choose two different people.");
    }
    if (isMerged(keep, old)) return keep; // nothing to change
    checkCanMerge(keep, old);

    // Nobody can change a bill, a payment or a person of this group until we are ready.
    const closedMessage = "This group is closed, so nobody can merge people now.";
    const group = await lockActiveGroup(groupId, me, closedMessage, session);
    await mergeBills(groupId, keep, old, session);
    await mergePayments(groupId, keep, old, session);
    await mergeMembers(group, keep, old, session);

    await saveActivity(
      {
        groupId,
        actorMemberId: me._id.equals(old._id) ? keep._id : me._id, // `old` does nothing any more
        type: "people_merged",
        targetId: keep._id,
        before: { name: old.name },
        after: { name: keep.name },
      },
      session,
    );
    return keep;
  });
}

module.exports = { mergePeople };
