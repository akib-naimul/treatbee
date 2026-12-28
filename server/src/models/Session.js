const mongoose = require("mongoose");

// One signed-in browser. We save only the hash of the token, never the token.
const sessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  tokenHash: { type: String, required: true, unique: true },
  // TTL index: MongoDB deletes the session by itself after this time.
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
});

module.exports = mongoose.model("Session", sessionSchema);
