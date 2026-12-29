const mongoose = require("mongoose");

const memberId = { type: mongoose.Schema.Types.ObjectId, ref: "Member" };

// Money that one person gave to another person of the group. The user only sees the word
// "payment". The app does not move money, it only remembers what people say.
const settlementSchema = new mongoose.Schema(
  {
    groupId: { type: mongoose.Schema.Types.ObjectId, ref: "Group", required: true },
    from: { ...memberId, required: true }, // who paid
    to: { ...memberId, required: true }, // who got the money
    amount: {
      type: Number, // whole poisha
      required: true,
      min: 1,
      validate: { validator: Number.isInteger, message: "Money must be whole poisha." },
    },
    method: { type: String, enum: ["cash", "bkash", "nagad", "card", "bank"], required: true },
    // A plain day like "2026-12-28", the same as the date of a bill.
    paidOn: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    note: { type: String, default: "" },
    status: {
      type: String,
      enum: ["pending", "confirmed", "rejected", "cancelled"],
      required: true,
    },
    recordedBy: { ...memberId, required: true }, // who told the app about it
    confirmedBy: { ...memberId, default: null },
    confirmedAt: { type: Date, default: null },
    requestId: { type: String, required: true }, // the same payment sent twice has the same one
  },
  { timestamps: true },
);

settlementSchema.index({ groupId: 1, status: 1 }); // the payments of a group
settlementSchema.index({ groupId: 1, requestId: 1 }, { unique: true }); // never save it twice

module.exports = mongoose.model("Settlement", settlementSchema);
