const Activity = require("../models/Activity");
const Group = require("../models/Group");
const Member = require("../models/Member");
const { findMyMembers } = require("./groups");

const PAGE_SIZE = 30; // lines in one answer

// What happened in all my groups, newest first. MongoDB ids go up over time, so we sort by them.
// `before` is the id of a line: then we give only older ones.
async function getMyActivity(user, before) {
  const myMembers = await findMyMembers(user);
  const inMyGroups = { groupId: { $in: myMembers.map((member) => member.groupId) } };

  // One line more than we send, so we know if there is more.
  const found = await Activity.find(before ? { ...inMyGroups, _id: { $lt: before } } : inMyGroups)
    .sort({ _id: -1 })
    .limit(PAGE_SIZE + 1)
    .lean();
  const lines = found.slice(0, PAGE_SIZE);

  // Everybody in these groups, also people who left: their names are still in the history.
  const groupIds = lines.map((line) => line.groupId);
  const [groups, members] = await Promise.all([
    Group.find({ _id: { $in: groupIds } }),
    Member.find({ groupId: { $in: groupIds } }).sort({ _id: 1 }),
  ]);

  return {
    // The owner can delete a group just now, between the two steps above. Then leave out its lines.
    lines: lines.filter((line) => groups.some((group) => group._id.equals(line.groupId))),
    groups: groups.map((group) => {
      const isHere = (row) => row.groupId.equals(group._id);
      return { group, me: myMembers.find(isHere), members: members.filter(isHere) };
    }),
    hasMore: found.length > PAGE_SIZE,
  };
}

// When somebody else did something for the last time in one of my groups, or null.
// `myMembers` comes from findMyMembers.
async function getLastNewsAt(myMembers) {
  const inMyGroups = { groupId: { $in: myMembers.map((member) => member.groupId) } };
  const myIds = myMembers.map((member) => member._id);
  // What I did under a name that was merged into mine is not news for me.
  const myOldNames = await Member.find({ ...inMyGroups, mergedInto: { $in: myIds } }).select("_id");
  const line = await Activity.findOne({
    ...inMyGroups,
    actorMemberId: { $nin: [...myIds, ...myOldNames.map((member) => member._id)] },
  })
    .sort({ _id: -1 })
    .select("createdAt")
    .lean();
  return line ? line.createdAt : null;
}

module.exports = { getMyActivity, getLastNewsAt };
