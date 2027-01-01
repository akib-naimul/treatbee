const mongoose = require("mongoose");
const Expense = require("../models/Expense");
const Member = require("../models/Member");
const Settlement = require("../models/Settlement");
const RuleError = require("../lib/RuleError");
const formatTaka = require("../lib/formatTaka");
const { getBalances, getWaitingPayments } = require("./balances");
const {
  nameTaken,
  findGroup,
  checkOwner,
  lockActiveGroup,
  getAllMembers,
  saveOneMore,
  saveName,
  saveActivity,
} = require("./groups");

// Nobody is ever erased from a group, because old bills and the history point to them. Who
// leaves gets the status "left". The most important rule: a person who left is always at 0.
//
// All changes below work the same way. In one transaction:
// 1. find out if there is something to do, 2. lock the group, 3. save the person and the history.

// ---------- Small helpers ----------

const isOwner = (group, member) => group.ownerMemberId.equals(member._id);
const isJoined = (member) => member.status === "active" && member.userId !== null;

// Find a person of this group, also somebody who left or was merged.
async function findPerson(groupId, memberId, session) {
  const person =
    mongoose.isValidObjectId(memberId) &&
    (await Member.findOne({ _id: memberId, groupId }).session(session));
  if (!person) {
    throw new RuleError(404, "MEMBER_NOT_FOUND", "We could not find this person in the group.");
  }
  return person;
}

// The same, but not somebody who was merged with another person. That name is only there for the
// old history, and nothing may happen with it any more.
async function findPersonToChange(groupId, memberId, session) {
  const person = await findPerson(groupId, memberId, session);
  if (person.status === "merged") {
    const message = `${person.name} was merged with another person, so this is not possible.`;
    throw new RuleError(409, "ALREADY_MERGED", message);
  }
  return person;
}

// I can change myself. The owner can change everybody.
function checkMeOrOwner(group, actor, person) {
  if (!person._id.equals(actor._id)) checkOwner(group, actor);
}

const savePersonActivity = (type, actor, person, change, session) =>
  saveActivity(
    { groupId: person.groupId, actorMemberId: actor._id, type, targetId: person._id, ...change },
    session,
  );

// ---------- Rename ----------

function renameMember(groupId, actor, memberId, name) {
  return mongoose.connection.transaction(async (session) => {
    const group = await findGroup(groupId, actor, session);
    const person = await findPersonToChange(groupId, memberId, session);
    checkMeOrOwner(group, actor, person);
    if (person.status === "left") {
      const message = `${person.name} has left the group, so the name cannot change now.`;
      throw new RuleError(409, "PERSON_LEFT", message);
    }
    if (person.name === name) return person; // nothing to change

    const closedMessage = "This group is closed, so nobody can change names now.";
    await lockActiveGroup(groupId, actor, closedMessage, session);
    const change = { before: { name: person.name }, after: { name } };
    person.name = name;
    await saveName(person, nameTaken, session);
    await savePersonActivity("member_renamed", actor, person, change, session);
    return person;
  });
}

// ---------- Leave and remove ----------

// The owner can leave only if another person who has joined takes care of the group.
function findNewOwner(members, actor, newOwnerId) {
  const friends = members.filter((member) => isJoined(member) && !member._id.equals(actor._id));
  if (friends.length === 0) {
    throw new RuleError(
      409,
      "NOBODY_ELSE_JOINED",
      "Nobody else has joined this group, so you cannot leave it. You can close or delete it.",
    );
  }
  const newOwner = friends.find((member) => member.id === newOwnerId);
  if (!newOwner) {
    throw new RuleError(
      409,
      "CHOOSE_NEW_OWNER",
      "Please choose who takes care of the group now. It must be somebody who has joined.",
    );
  }
  return newOwner;
}

// "Nusrat still owes ৳470." or "You still get ৳515."
function checkIsSquare(person, isMe, balance) {
  if (balance === 0) return;
  const words = balance < 0 ? ["owe", "owes"] : ["get", "gets"];
  const who = isMe ? `You still ${words[0]}` : `${person.name} still ${words[1]}`;
  throw new RuleError(409, "BALANCE_NOT_ZERO", `${who} ${formatTaka(Math.abs(balance))}.`);
}

// A "no" to a payment changes the balance of both people. So nobody can leave before the answer.
function checkNothingWaits(person, actor, members, payments) {
  const waiting = getWaitingPayments(members, payments).find(
    ({ from, to }) => from.equals(person._id) || to.equals(person._id),
  );
  if (!waiting) return;

  const nameOf = (id) => members.find((member) => member._id.equals(id)).name;
  const isMe = (id) => actor._id.equals(id);
  const receiver = isMe(waiting.to) ? "You still have" : `${nameOf(waiting.to)} still has`;
  const payer = isMe(waiting.from) ? "you" : nameOf(waiting.from);
  throw new RuleError(
    409,
    "PAYMENT_WAITING",
    `${receiver} to answer a payment of ${formatTaka(waiting.amount)} from ${payer}.`,
  );
}

// I leave, or the owner removes somebody. The user stays connected, so this person can come back.
function removeMember(groupId, actor, memberId, newOwnerId) {
  return mongoose.connection.transaction(async (session) => {
    const oldGroup = await findGroup(groupId, actor, session);
    const person = await findPersonToChange(groupId, memberId, session);
    checkMeOrOwner(oldGroup, actor, person);
    if (person.status === "left") return person; // already done, for example after a double tap

    const closedMessage = "This group is closed, so nobody can leave it now.";
    const group = await lockActiveGroup(groupId, actor, closedMessage, session);
    const isMe = person._id.equals(actor._id);

    // Nobody can add or change a bill or a payment until we are ready, so these stay right.
    const members = await getAllMembers(groupId).session(session);
    const expenses = await Expense.find({ groupId, deletedAt: null })
      .select("payers splits")
      .lean()
      .session(session);
    const payments = await Settlement.find({ groupId })
      .select("from to amount status")
      .lean()
      .session(session);

    checkIsSquare(person, isMe, getBalances(members, expenses, payments)[person.id]);
    checkNothingWaits(person, actor, members, payments);

    if (isOwner(group, person)) {
      const newOwner = findNewOwner(members, actor, newOwnerId);
      group.ownerMemberId = newOwner._id;
      await group.save({ session });
      await savePersonActivity("owner_changed", actor, newOwner, {}, session);
    }

    person.status = "left";
    await person.save({ session });
    const type = isMe ? "member_left" : "member_removed";
    await savePersonActivity(type, actor, person, { before: { name: person.name } }, session);
    return person;
  });
}

// ---------- Bring back ----------

// The owner takes back a person who never joined. Who has joined comes back with the invite link.
function bringBackMember(groupId, actor, memberId) {
  return mongoose.connection.transaction(async (session) => {
    checkOwner(await findGroup(groupId, actor, session), actor);
    const person = await findPersonToChange(groupId, memberId, session);
    if (person.status === "active") return person; // already here
    if (person.userId !== null) {
      const message = `${person.name} can come back with the invite link.`;
      throw new RuleError(409, "HAS_JOINED", message);
    }

    const closedMessage = "This group is closed, so nobody can come back now.";
    await lockActiveGroup(groupId, actor, closedMessage, session);
    const makeTakenError = (name) =>
      new RuleError(
        409,
        "NAME_TAKEN",
        `Another person in this group is called ${name} now. Change that name first.`,
      );
    await saveOneMore(person, makeTakenError, session);
    await savePersonActivity("member_brought_back", actor, person, {}, session);
    return person;
  });
}

module.exports = { findPerson, renameMember, removeMember, bringBackMember };
