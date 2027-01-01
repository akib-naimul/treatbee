const mongoose = require("mongoose");
const Group = require("../models/Group");
const Member = require("../models/Member");
const RuleError = require("../lib/RuleError");
const {
  DUPLICATE,
  nameTaken,
  checkOwner,
  lockGroup,
  lockActiveGroup,
  saveOneMore,
  saveActivity,
} = require("./groups");
const { replaceEmailName } = require("./users");

const nameJustTaken = () =>
  new RuleError(409, "NAME_JUST_TAKEN", "Someone just took this name. Please pick again.");

const nameOnList = (name) =>
  new RuleError(
    409,
    "NAME_TAKEN",
    `${name} is already on the list. If that is you, go back and pick it.`,
  );

// Find the group of an invite link. `session` is only needed inside a transaction.
async function findGroupByToken(token, session = null) {
  const group = await Group.findOne({ inviteToken: token }).session(session);
  if (!group) {
    throw new RuleError(
      404,
      "LINK_NOT_FOUND",
      "This link does not work any more. Ask your friend for a new one.",
    );
  }
  return group;
}

// Me in this group, also if I left it. One user is never two people in a group.
const findMyMember = (group, user, session = null) =>
  Member.findOne({ groupId: group._id, userId: user._id }).session(session);

// I left this group before, so my old bills are waiting for me under my old name.
const wasHere = ({ name }) =>
  new RuleError(
    409,
    "WAS_HERE",
    `You were here before as ${name}. Please join again with that name.`,
  );

// Connect my user to a name in the list. It is one step in the database,
// and it works only if the name is still free.
async function takeName(group, user, memberId, session) {
  const member = await Member.findOneAndUpdate(
    { _id: memberId, groupId: group._id, status: "active", userId: null },
    { $set: { userId: user._id } },
    { session, returnDocument: "after" },
  );
  if (!member) throw nameJustTaken();
  return member;
}

// The same member gets active again, so all old bills are still mine. `name` is only needed if
// somebody else has my old name now.
async function comeBackAs(myMember, name, session) {
  if (!myMember) {
    const message = "You were not in this group before. Please pick your name from the list.";
    throw new RuleError(409, "NOT_HERE_BEFORE", message);
  }
  if (name) myMember.name = name;
  return saveOneMore(myMember, nameTaken, session);
}

// Join with a name from the list (memberId) or with a new name. Who left this group before sends
// `comeBack` instead. Gives back my member.
async function joinGroup(user, token, { memberId, name, comeBack }) {
  try {
    return await mongoose.connection.transaction(async (session) => {
      const group = await findGroupByToken(token, session);

      // Already in the group, for example after a double tap: change nothing.
      const myMember = await findMyMember(group, user, session);
      if (myMember?.status === "active") return myMember;
      if (myMember && !comeBack) throw wasHere(myMember);

      const closedMessage = "This group is closed, so nobody can join it now.";
      await lockActiveGroup(group._id, null, closedMessage, session);
      let member;
      if (comeBack) {
        member = await comeBackAs(myMember, name, session);
      } else if (memberId) {
        member = await takeName(group, user, memberId, session);
      } else {
        const newMember = new Member({ groupId: group._id, name, userId: user._id });
        member = await saveOneMore(newMember, nameOnList, session);
      }

      await replaceEmailName(user, member.name, session);
      await saveActivity(
        {
          groupId: group._id,
          actorMemberId: member._id,
          type: comeBack ? "member_came_back" : "member_joined",
          targetId: member._id,
          after: { name: member.name },
        },
        session,
      );
      return member;
    });
  } catch (error) {
    if (error.code !== DUPLICATE) throw error;
    // The unique index says I am already in this group, from another request at
    // the same time. Answer with the membership that was saved.
    const myMember = await findMyMember(await findGroupByToken(token), user);
    if (!myMember) throw error;
    if (myMember.status !== "active") throw wasHere(myMember);
    return myMember;
  }
}

// Make a new link. The old one stops working at once. Only for the owner.
async function resetLink(group, actor) {
  const inviteToken = Group.newInviteToken();
  await mongoose.connection.transaction(async (session) => {
    checkOwner(await lockGroup(group._id, actor, session), actor);
    await Group.updateOne({ _id: group._id }, { $set: { inviteToken } }, { session });
    // Never save the token here: everybody in the group can read the history.
    await saveActivity(
      { groupId: group._id, actorMemberId: actor._id, type: "link_reset", targetId: group._id },
      session,
    );
  });
  return inviteToken;
}

// Take the user away from a name: "That's not me", or the owner fixes a mistake.
// The name and its bills stay in the group.
async function disconnectMember(groupId, actor, memberId) {
  const notFound = () =>
    new RuleError(404, "MEMBER_NOT_FOUND", "We could not find this person in the group.");
  if (!mongoose.isValidObjectId(memberId)) throw notFound();

  return mongoose.connection.transaction(async (session) => {
    const group = await lockGroup(groupId, actor, session);
    const member = await Member.findOne({ _id: memberId, groupId, status: "active" }).session(session);
    if (!member) throw notFound();

    const iAmOwner = group.ownerMemberId.equals(actor._id);
    const isMe = member._id.equals(actor._id); // lockGroup checked that this name is still mine
    if (!iAmOwner && !isMe) {
      throw new RuleError(403, "NOT_ALLOWED", "Only the person who takes care of the group can do this.");
    }
    if (group.ownerMemberId.equals(member._id)) {
      throw new RuleError(
        409,
        "OWNER_MUST_STAY",
        "The person who takes care of the group cannot be disconnected.",
      );
    }
    if (member.userId === null) {
      throw new RuleError(409, "NOT_JOINED", `${member.name} has not joined yet.`);
    }

    member.userId = null;
    await member.save({ session });
    await saveActivity(
      {
        groupId,
        actorMemberId: actor._id,
        type: "member_disconnected",
        targetId: member._id,
        after: { name: member.name },
      },
      session,
    );
    return member;
  });
}

module.exports = { findGroupByToken, joinGroup, resetLink, disconnectMember };
