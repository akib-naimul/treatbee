const mongoose = require("mongoose");
const Group = require("../models/Group");
const Member = require("../models/Member");
const Activity = require("../models/Activity");
const Expense = require("../models/Expense");
const Settlement = require("../models/Settlement");
const RuleError = require("../lib/RuleError");
const { getLeftIds, peopleOfBill, peopleOfPayment } = require("../lib/leftPeople");
const { canConfirm } = require("../lib/paymentRules");
const { getBalances } = require("./balances");
const { replaceEmailName } = require("./users");

const MAX_PEOPLE = 50; // in one group, including me
const COUNTS = ["pending", "confirmed"]; // the payments that count in the balance
const DUPLICATE = 11000; // MongoDB's code for "this value already exists"

const nameTaken = (name) =>
  new RuleError(
    409,
    "NAME_TAKEN",
    `${name} is already in this group. Try a small change, like ${name} K.`,
  );

// About transactions: everything inside works together, or nothing is saved.
// Every database call inside needs { session }, or it is not part of it.
// MongoDB can run the function again if two requests touch the same data.

// The owner can delete a group, or I can leave it, while another request is on its way.
const groupNotFound = () =>
  new RuleError(404, "GROUP_NOT_FOUND", "We could not find this group.");

// Two people were merged into one while this request was on its way, so its ids are old.
// The next try gets the new ones. It is not "not found": everybody is still in the group.
const mergedJustNow = () =>
  new RuleError(409, "PEOPLE_MERGED", "Two people were merged just now. Please try again.");

// Add 1 to the version of a group. Do this first in a transaction: if two requests change
// the same group at the same time, MongoDB makes one of them start again. So everything
// we read after this is always right, also who the owner is.
//
// `actor` is the member who wants to change something. Maybe this person left, or was removed,
// just before this. Then there is no group for them any more. null means: somebody who joins.
async function lockGroup(groupId, actor, session) {
  const group = await Group.findOneAndUpdate(
    { _id: groupId },
    { $inc: { version: 1 } },
    { session, returnDocument: "after" },
  );
  if (!group) throw groupNotFound();
  if (actor !== null) await checkIsHere(actor, session);
  return group;
}

// Is this member still in the group, with the same user?
async function checkIsHere(actor, session) {
  const member = await Member.findById(actor._id).session(session);
  if (member?.status === "merged") throw mergedJustNow();
  const isHere = member?.status === "active" && actor.userId.equals(member.userId);
  if (!isHere) throw groupNotFound();
}

// The same, but only for a group that is not closed. The error also undoes the new version.
async function lockActiveGroup(groupId, actor, closedMessage, session) {
  const group = await lockGroup(groupId, actor, session);
  if (group.status === "closed") throw new RuleError(409, "GROUP_CLOSED", closedMessage);
  return group;
}

// Some things are only for the owner: who started the group, or who takes care of it now.
function checkOwner(group, actor) {
  if (!group.ownerMemberId.equals(actor._id)) {
    throw new RuleError(403, "OWNER_ONLY", "Only the person who takes care of the group can do this.");
  }
}

// Save one more active person in a group: a new one, or one who comes back. Call
// lockActiveGroup first, so the count is right.
async function saveOneMore(member, makeTakenError, session) {
  const count = await Member.findActive(member.groupId).countDocuments().session(session);
  if (count >= MAX_PEOPLE) {
    throw new RuleError(409, "GROUP_FULL", `A group can have at most ${MAX_PEOPLE} people.`);
  }
  member.status = "active";
  return saveName(member, makeTakenError, session);
}

// Save a person whose name may be new. `makeTakenError` makes the error for a name that is
// already used.
async function saveName(member, makeTakenError, session) {
  try {
    return await member.save({ session });
  } catch (error) {
    // There are two unique indexes. Only the one with the name means "name taken".
    if (error.code === DUPLICATE && error.keyPattern.name) throw makeTakenError(member.name);
    throw error;
  }
}

// A bill or a payment with somebody who left cannot change, so this person always stays at 0.
// `what` is "bill" or "payment". Call lockActiveGroup first.
async function checkNobodyLeft(groupId, memberIds, what, session) {
  const inList = { groupId, _id: { $in: memberIds }, status: "left" };
  const person = await Member.findOne(inList).session(session);
  if (person) {
    throw new RuleError(
      409,
      "PERSON_LEFT",
      `${person.name} has left the group, so this ${what} cannot change any more.`,
    );
  }
}

// Add one line to the history of the group.
const saveActivity = (fields, session) => Activity.create([fields], { session });

// Did I already make a group with this requestId? Gives back the group and me, or null.
async function findMyGroupByRequest(user, requestId) {
  if (!requestId) return null;
  const group = await Group.findOne({ createdBy: user._id, requestId });
  const me = group && (await Member.findOne({ groupId: group._id, userId: user._id, status: "active" }));
  return me && { group, me, isNew: false };
}

// Make a group. If the same request comes twice, give back the first group.
async function createGroup(user, input) {
  try {
    return await saveNewGroup(user, input);
  } catch (error) {
    if (error.code !== DUPLICATE) throw error;
    // The unique index stopped us: we already have a group with this requestId.
    const saved = await findMyGroupByRequest(user, input.requestId);
    if (!saved) throw error;
    return saved;
  }
}

// Save a group with me as the owner, and one member for each other name.
function saveNewGroup(user, { requestId, name, myName, people }) {
  return mongoose.connection.transaction(async (session) => {
    // The group needs the owner's id, and the owner needs the group's id.
    // Mongoose makes both ids here, before anything is saved.
    const group = new Group({ name, requestId, createdBy: user._id });
    const owner = new Member({ groupId: group._id, name: myName, userId: user._id });
    group.ownerMemberId = owner._id;
    const others = people.map((personName) => new Member({ groupId: group._id, name: personName }));
    const members = [owner, ...others];

    await group.save({ session });

    try {
      await Member.insertMany(members, { session });
    } catch (error) {
      if (error.code !== DUPLICATE) throw error;
      // MongoDB tells us which one in the list was the problem.
      const [problem] = [].concat(error.writeErrors);
      throw nameTaken(members[problem.index].name);
    }

    await replaceEmailName(user, myName, session);
    await saveActivity(
      {
        groupId: group._id,
        actorMemberId: owner._id,
        type: "group_created",
        targetId: group._id,
        after: { name },
      },
      session,
    );

    return { group, me: owner, isNew: true };
  });
}

// Add a name to a group. This person has no user yet.
function addMember(groupId, actor, name) {
  return mongoose.connection.transaction(async (session) => {
    const message = "This group is closed, so nobody can add people now.";
    await lockActiveGroup(groupId, actor, message, session);
    const member = await saveOneMore(new Member({ groupId, name }), nameTaken, session);
    await saveActivity(
      {
        groupId,
        actorMemberId: actor._id,
        type: "member_added",
        targetId: member._id,
        after: { name },
      },
      session,
    );
    return member;
  });
}

// The group as it is now. The one from the start of the request can be old: another person can
// be the owner now, or I am not in it any more.
async function findGroup(groupId, actor, session) {
  const group = await Group.findById(groupId).session(session);
  if (!group) throw groupNotFound();
  await checkIsHere(actor, session);
  return group;
}

// Rename, close or open a group again. `change` is { name } or { status }. Only for the owner.
function changeGroup(group, actor, { name, status }) {
  return mongoose.connection.transaction(async (session) => {
    const old = await findGroup(group._id, actor, session);
    checkOwner(old, actor);
    // Nothing to change, for example after a double tap. The history does not get a second line.
    if (old.name === name || old.status === status) return old;

    if (name !== undefined) {
      const message = "This group is closed. Open it again to change its name.";
      const renamed = await lockActiveGroup(group._id, actor, message, session);
      renamed.name = name;
      await renamed.save({ session });
      const change = { before: { name: old.name }, after: { name } };
      await saveGroupActivity("group_renamed", group, actor, change, session);
      return renamed;
    }

    const changed = await lockGroup(group._id, actor, session);
    changed.status = status;
    await changed.save({ session });
    const type = status === "closed" ? "group_closed" : "group_reopened";
    await saveGroupActivity(type, group, actor, {}, session);
    return changed;
  });
}

const saveGroupActivity = (type, group, actor, change, session) =>
  saveActivity(
    { groupId: group._id, actorMemberId: actor._id, type, targetId: group._id, ...change },
    session,
  );

// Erase a group with everything in it. Only for the owner, and only if nobody else has joined.
// A friend who joins at the same moment changes the same group. So MongoDB lets only one of the
// two win: the friend finds no group any more, or we find the friend here.
function deleteGroup(group, actor) {
  return mongoose.connection.transaction(async (session) => {
    checkOwner(await lockGroup(group._id, actor, session), actor);
    const inGroup = { groupId: group._id };

    const friend = await Member.findOne({
      ...inGroup,
      status: "active",
      userId: { $ne: null }, // has joined
      _id: { $ne: actor._id }, // and is not me
    }).session(session);
    if (friend) {
      throw new RuleError(
        409,
        "OTHERS_JOINED",
        "Other people are in this group, so you can only close it.",
      );
    }

    // One after the other: a transaction cannot do two things at the same time.
    for (const Model of [Expense, Settlement, Activity, Member]) {
      await Model.deleteMany(inGroup, { session });
    }
    await Group.deleteOne({ _id: group._id }, { session });
  });
}

// The active members, in the order they were added. MongoDB ids go up over time.
function getMembers(groupId) {
  return Member.findActive(groupId).sort({ _id: 1 });
}

// Everybody in the group, also people who left. For the balances.
function getAllMembers(groupId) {
  return Member.find({ groupId }).sort({ _id: 1 });
}

// The people of a group for the page of `me`: everybody, and a list for each status. If I left
// while the server was reading, I do not see the group any more.
async function getPeople(group, me, { expenses = [], payments = [] }) {
  const all = await getAllMembers(group._id);
  checkNoMerge(all, [group.ownerMemberId, me._id], expenses, payments);
  const withStatus = (status) => all.filter((member) => member.status === status);
  const members = withStatus("active");
  if (!members.some((member) => member.id === me.id)) throw groupNotFound();
  return { all, members, formerMembers: withStatus("left"), mergedMembers: withStatus("merged") };
}

// We read the people last. Is a merged person in something that we read before? Then the merge was
// saved in between: one half is old and the other half is new, so the numbers can be wrong.
// A payment that does not count can have a merged person, because those never change.
function checkNoMerge(members, memberIds, expenses, payments) {
  const merged = members.filter((member) => member.status === "merged").map((member) => member.id);
  if (merged.length === 0) return;
  const used = [
    ...memberIds,
    ...expenses.flatMap(peopleOfBill),
    ...payments.filter(({ status }) => COUNTS.includes(status)).flatMap(peopleOfPayment),
  ];
  if (used.some((id) => merged.includes(String(id)))) throw mergedJustNow();
}

// Me in each of my groups. In a group that I left, I do not see anything any more.
function findMyMembers(user) {
  return Member.find({ userId: user._id, status: "active" });
}

// My groups, newest change first, each with my balance and the payments that wait for me.
// `myMembers` comes from findMyMembers.
async function getMyGroups(myMembers) {
  const inMyGroups = { groupId: { $in: myMembers.map((member) => member.groupId) } };

  // One query for all groups, not one for each group. The members come after the bills
  // and payments: then everybody who is in one of them is also in the list of members.
  const allExpenses = await Expense.find({ ...inMyGroups, deletedAt: null })
    .select("groupId payers splits createdAt")
    .lean(); // plain objects are faster, and here can be many bills
  const allPayments = await Settlement.find(inMyGroups)
    .select("groupId from to amount status")
    .lean();
  const allMembers = await Member.find(inMyGroups);
  const groups = await Group.find({ _id: inMyGroups.groupId }).sort({ updatedAt: -1 });

  return groups.map((group) => {
    const isHere = (row) => row.groupId.equals(group._id);
    const expenses = allExpenses.filter(isHere);
    const payments = allPayments.filter(isHere);
    const members = allMembers.filter(isHere);
    const me = myMembers.find(isHere);
    checkNoMerge(members, [me._id], expenses, payments);
    const leftIds = getLeftIds(members);
    const balances = getBalances(members, expenses, payments);
    const addedTimes = expenses.map((expense) => expense.createdAt.getTime());
    return {
      group,
      memberCount: members.filter((member) => member.status === "active").length,
      myBalance: balances[me.id],
      toConfirm: payments.filter((payment) => canConfirm(group, me, payment, leftIds)).length,
      lastBillAt: addedTimes.length > 0 ? new Date(Math.max(...addedTimes)) : null,
    };
  });
}

module.exports = {
  MAX_PEOPLE,
  DUPLICATE,
  createGroup,
  addMember,
  changeGroup,
  deleteGroup,
  getMembers,
  getAllMembers,
  getPeople,
  findMyMembers,
  getMyGroups,
  // Also used in people.js, merge.js, join.js, expenses.js and payments.js:
  nameTaken,
  groupNotFound,
  COUNTS,
  checkIsHere,
  findGroup,
  checkOwner,
  lockGroup,
  lockActiveGroup,
  saveOneMore,
  saveName,
  checkNobodyLeft,
  saveActivity,
};
