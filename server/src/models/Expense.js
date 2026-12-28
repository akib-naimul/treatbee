const mongoose = require("mongoose");

const memberId = { type: mongoose.Schema.Types.ObjectId, ref: "Member", required: true };

// Money is always whole poisha. 0 is allowed only for a share: 1 poisha between 3 people.
const poisha = (min) => ({
  type: Number,
  required: true,
  min,
  validate: { validator: Number.isInteger, message: "Money must be whole poisha." },
});

const payerSchema = new mongoose.Schema({ memberId, amount: poisha(1) }, { _id: false });

const splitSchema = new mongoose.Schema(
  {
    memberId,
    amount: poisha(0),
    weight: Number, // only for "equal" (always 1) and "shares"
  },
  { _id: false },
);

// One bill: who paid, and what each person's share is.
const expenseSchema = new mongoose.Schema(
  {
    groupId: { type: mongoose.Schema.Types.ObjectId, ref: "Group", required: true },
    title: { type: String, required: true },
    // A plain day like "2026-12-28". A Date also has a time zone, so the day could change.
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    note: { type: String, default: "" },
    amount: poisha(1),
    payers: [payerSchema], // adds up to amount
    splitType: { type: String, enum: ["equal", "shares", "exact", "treat"], required: true },
    splits: [splitSchema], // adds up to amount
    splitSeed: { type: Number, required: true }, // decides who gets the extra taka
    createdBy: memberId,
    version: { type: Number, default: 1 }, // goes up by 1 on every edit
    requestId: { type: String, required: true }, // the same bill sent twice has the same one
    deletedAt: { type: Date, default: null }, // null means the bill is not deleted
  },
  { timestamps: true },
);

expenseSchema.index({ groupId: 1, date: -1 }); // the list of bills, newest first
expenseSchema.index({ groupId: 1, requestId: 1 }, { unique: true }); // never save a bill twice

module.exports = mongoose.model("Expense", expenseSchema);
