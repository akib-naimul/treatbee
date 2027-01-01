const mongoose = require("mongoose");

// The history of a group. We only add to it. We never change or delete a line. Only when the
// owner deletes the whole group, its history is erased too.
const activitySchema = new mongoose.Schema(
  {
    groupId: { type: mongoose.Schema.Types.ObjectId, ref: "Group", required: true },
    actorMemberId: { type: mongoose.Schema.Types.ObjectId, ref: "Member", required: true }, // who did it
    type: { type: String, required: true }, // for example "member_added"
    targetId: mongoose.Schema.Types.ObjectId, // what it was done to
    before: mongoose.Schema.Types.Mixed, // the old values
    after: mongoose.Schema.Types.Mixed, // the new values
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

activitySchema.index({ groupId: 1, createdAt: 1 });
activitySchema.index({ groupId: 1, _id: -1 }); // for the page "Activity": the newest lines first

module.exports = mongoose.model("Activity", activitySchema);
