const mongoose = require("mongoose");

// The email code for signing in. There is only one document for each email.
const loginCodeSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  codeHash: String, // never the code itself. Removed when the code is used.
  attempts: Number, // how many times someone tried the current code
  sendCount: Number, // how many codes we made. Starts again after deleteAt.
  sentAt: Date, // when we made the last code
  expiresAt: Date, // when the current code stops working
  // TTL index: MongoDB deletes the document by itself after this time.
  deleteAt: { type: Date, index: { expires: 0 } },
});

module.exports = mongoose.model("LoginCode", loginCodeSchema);
