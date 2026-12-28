const mongoose = require("mongoose");

// A person who can sign in.
const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    avatarUrl: String,
    // Empty for people who sign in with an email code. The unique rule checks only
    // strings, so many users can have no googleId.
    googleId: {
      type: String,
      index: { unique: true, partialFilterExpression: { googleId: { $type: "string" } } },
    },
  },
  { timestamps: true }, // adds createdAt and updatedAt
);

module.exports = mongoose.model("User", userSchema);
