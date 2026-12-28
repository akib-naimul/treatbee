const mongoose = require("mongoose");

// A person who can sign in.
const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    avatarUrl: String,
    googleId: String, // empty for people who sign in with an email code
  },
  { timestamps: true }, // adds createdAt and updatedAt
);

module.exports = mongoose.model("User", userSchema);
