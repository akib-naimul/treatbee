const mongoose = require("mongoose");
const Group = require("../models/Group");
const Member = require("../models/Member");
const sendError = require("../lib/sendError");

// Use this after requireUser, on every route with a :groupId.
// Only active members can continue. Then req.group and req.member are ready.
async function requireMember(req, res, next) {
  const { groupId } = req.params;

  if (mongoose.isValidObjectId(groupId)) {
    const member = await Member.findOne({ groupId, userId: req.user._id, status: "active" });
    const group = member && (await Group.findById(groupId));
    if (group) {
      req.member = member;
      req.group = group;
      return next();
    }
  }

  // The same answer every time, so nobody can find out which groups exist.
  sendError(res, 404, "GROUP_NOT_FOUND", "We could not find this group.");
}

module.exports = requireMember;
