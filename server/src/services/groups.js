const mongoose = require("mongoose");
const Group = require("../models/Group");
const Member = require("../models/Member");
const Activity = require("../models/Activity");
const Expense = require("../models/Expense");
const Settlement = require("../models/Settlement");
const RuleError = require("../lib/RuleError");
const { canConfirm } = require("../lib/paymentRules");
const { getBalances } = require("./balances");
const { replaceEmailName } = require("./users");

const MAX_PEOPLE = 50; // in one group, including me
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

// The owner can delete a group while another request is on its way.
const groupNotFound = () =>
  new RuleError(404, "GROUP_NOT_FOUND", "We could not find this group.");

// Add 1 to the version of a group. Do this first in a transaction: if two requests change
// the same group at the same time, MongoDB makes one of them start again. So everything
// we read after this is always right.
async function lockGroup(groupId, session) {
  const group = await Group.findOneAndUpdate(
    { _id: groupId },
    { $inc: { version: 1 } },
    { session, returnDocument: "after" },
  );
  if (!group) throw groupNotFound();
  return group;
}

// The same, but only for a group that is not closed. The error also undoes the new version.
async function lockActiveGroup(groupId, closedMessage, session) {
  const group = await lockGroup(groupId, session);
  if (group.status === "closed") throw new RuleError(409, "GROUP_CLOSED", closedMessage);
  return group;
}

// Some things are only for the person who started the group.
function checkOwner(group, actor) {
  if (!group.ownerMemberId.equals(actor._id)) {
    throw new RuleError(403, "OWNER_ONLY", "Only the person who started the group can do this.");
  }
}

// Save one more person in a group. `makeTakenError` makes the error for a name that
// is already used. Call lockActiveGroup first, so the count is right.
async function saveNewMember(fields, makeTakenError, session) {
  const count = await Member.findActive(fields.groupId).countDocuments().session(session);
  if (count >= MAX_PEOPLE) {
    throw new RuleError(409, "GROUP_FULL", `A group can have at most ${MAX_PEOPLE} people.`);
  }

  const member = new Member(fields);
  try {
    await member.save({ session });
  } catch (error) {
    // There are two unique indexes. Only the one with the name means "name taken".
    if (error.code === DUPLICATE && error.keyPattern.name) throw makeTakenError(fields.name);
    throw error;
  }
  return member;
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
    await lockActiveGroup(groupId, "This group is closed, so nobody can add people now.", session);
    const member = await saveNewMember({ groupId, name }, nameTaken, session);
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

// Rename, close or open a group again. `change` is { name } or { status }. Only for the owner.
function changeGroup(group, actor, { name, status }) {
  checkOwner(group, actor);

  return mongoose.connection.transaction(async (session) => {
    const old = await Group.findById(group._id).session(session);
    if (!old) throw groupNotFound();
    // Nothing to change, for example after a double tap. The history does not get a second line.
    if (old.name === name || old.status === status) return old;

    if (name !== undefined) {
      const message = "This group is closed. Open it again to change its name.";
      const renamed = await lockActiveGroup(group._id, message, session);
      renamed.name = name;
      await renamed.save({ session });
      const change = { before: { name: old.name }, after: { name } };
      await saveGroupActivity("group_renamed", group, actor, change, session);
      return renamed;
    }

    const changed = await lockGroup(group._id, session);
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
  checkOwner(group, actor);

  return mongoose.connection.transaction(async (session) => {
    await lockGroup(group._id, session);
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
    const balances = getBalances(members, expenses, payments);
    const addedTimes = expenses.map((expense) => expense.createdAt.getTime());
    return {
      group,
      memberCount: members.filter((member) => member.status === "active").length,
      myBalance: balances[me.id],
      toConfirm: payments.filter((payment) => canConfirm(group, me, payment)).length,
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
  findMyMembers,
  getMyGroups,
  // Also used in join.js, expenses.js and payments.js:
  checkOwner,
  lockGroup,
  lockActiveGroup,
  saveNewMember,
  saveActivity,
};
