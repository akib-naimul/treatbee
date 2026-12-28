const mongoose = require("mongoose");
const Group = require("../models/Group");
const Member = require("../models/Member");
const Activity = require("../models/Activity");
const User = require("../models/User");
const RuleError = require("../lib/RuleError");
const { nameFromEmail } = require("./users");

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

// Make a group with me as the owner, and one member for each other name.
function createGroup(user, { name, myName, people }) {
  return mongoose.connection.transaction(async (session) => {
    // The group needs the owner's id, and the owner needs the group's id.
    // Mongoose makes both ids here, before anything is saved.
    const group = new Group({ name });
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

    // An email code user has no real name yet, so use this one.
    await User.updateOne(
      { _id: user._id, name: nameFromEmail(user.email) },
      { $set: { name: myName } },
      { session },
    );

    await Activity.create(
      [
        {
          groupId: group._id,
          actorMemberId: owner._id,
          type: "group_created",
          targetId: group._id,
          after: { name },
        },
      ],
      { session },
    );

    return { group, me: owner, members };
  });
}

// Add a name to a group. This person has no user yet.
function addMember(groupId, actor, name) {
  return mongoose.connection.transaction(async (session) => {
    // Change the group first. If two requests do this at the same time, MongoDB
    // makes one of them start again, so the count below is always right.
    const group = await Group.findOneAndUpdate(
      { _id: groupId, status: "active" },
      { $inc: { version: 1 } },
      { session },
    );
    if (!group) {
      throw new RuleError(409, "GROUP_CLOSED", "This group is closed. Open it again to add people.");
    }

    const count = await Member.findActive(groupId).countDocuments().session(session);
    if (count >= MAX_PEOPLE) {
      throw new RuleError(409, "GROUP_FULL", `A group can have at most ${MAX_PEOPLE} people.`);
    }

    const member = new Member({ groupId, name });
    try {
      await member.save({ session });
    } catch (error) {
      if (error.code === DUPLICATE) throw nameTaken(name);
      throw error;
    }

    await Activity.create(
      [
        {
          groupId,
          actorMemberId: actor._id,
          type: "member_added",
          targetId: member._id,
          after: { name },
        },
      ],
      { session },
    );

    return member;
  });
}

// The active members, in the order they were added. MongoDB ids go up over time.
function getMembers(groupId) {
  return Member.findActive(groupId).sort({ _id: 1 });
}

// My groups, newest change first.
async function getMyGroups(user) {
  const myMembers = await Member.find({ userId: user._id, status: "active" });
  const groupIds = myMembers.map((member) => member.groupId);
  const groups = await Group.find({ _id: { $in: groupIds } }).sort({ updatedAt: -1 });

  return Promise.all(
    groups.map(async (group) => ({
      group,
      memberCount: await Member.findActive(group._id).countDocuments(),
    })),
  );
}

module.exports = { MAX_PEOPLE, createGroup, addMember, getMembers, getMyGroups };
