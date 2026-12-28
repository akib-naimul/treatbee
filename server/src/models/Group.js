const crypto = require("node:crypto");
const mongoose = require("mongoose");

// The secret part of the invite link. 32 random bytes, so nobody can guess it.
const newInviteToken = () => crypto.randomBytes(32).toString("base64url");

// Some friends who share costs.
const groupSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    currency: { type: String, enum: ["BDT"], default: "BDT" }, // the only one for now
    ownerMemberId: { type: mongoose.Schema.Types.ObjectId, ref: "Member", required: true },
    inviteToken: { type: String, unique: true, default: newInviteToken },
    linkViewAllowed: { type: Boolean, default: true }, // look at the group before signing in
    status: { type: String, enum: ["active", "closed"], default: "active" },
    version: { type: Number, default: 1 }, // goes up by 1 on every change
  },
  { timestamps: true }, // adds createdAt and updatedAt
);

groupSchema.statics.newInviteToken = newInviteToken; // to make a new link later

module.exports = mongoose.model("Group", groupSchema);
