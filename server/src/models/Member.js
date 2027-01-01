const mongoose = require("mongoose");

// Strength 2 means: capital and small letters are the same, so "Rafi" is "rafi".
const SAME_NAME = { locale: "en", strength: 2 };

// A name inside one group. It can be connected to a user, but it does not have to be.
const memberSchema = new mongoose.Schema(
  {
    groupId: { type: mongoose.Schema.Types.ObjectId, ref: "Group", required: true },
    name: { type: String, required: true },
    // null means this person has not joined yet
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    status: { type: String, enum: ["active", "left", "merged"], default: "active" },
    mergedInto: { type: mongoose.Schema.Types.ObjectId, ref: "Member" }, // the one who stayed, only after a merge
  },
  { timestamps: true },
);

// One user can be only one member of a group. Members with no user are not checked.
memberSchema.index(
  { groupId: 1, userId: 1 },
  { unique: true, partialFilterExpression: { userId: { $type: "objectId" } } },
);

// Two active members of a group cannot have the same name.
memberSchema.index(
  { groupId: 1, name: 1 },
  { unique: true, partialFilterExpression: { status: "active" }, collation: SAME_NAME },
);

memberSchema.index({ userId: 1 }); // to find all groups of one user
memberSchema.index({ groupId: 1 }); // to find everybody in a group, also people who left

// The active members of one group. MongoDB can use the name index only if the
// search has the same collation. Without it, it would read every member we have.
memberSchema.statics.findActive = function (groupId) {
  return this.find({ groupId, status: "active" }).collation(SAME_NAME);
};

module.exports = mongoose.model("Member", memberSchema);
