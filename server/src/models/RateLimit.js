const mongoose = require("mongoose");

// How many times something happened in one hour or one day.
const rateLimitSchema = new mongoose.Schema({
  // What we count, for whom (a hash, never the address itself) and in which hour or day.
  key: { type: String, required: true, unique: true },
  count: { type: Number, required: true },
  // TTL index: MongoDB deletes the document by itself when the hour or the day is over.
  deleteAt: { type: Date, required: true, index: { expires: 0 } },
});

module.exports = mongoose.model("RateLimit", rateLimitSchema);
