const crypto = require("node:crypto");
const Session = require("../models/Session");
const User = require("../models/User");

const SESSION_LENGTH = 30 * 24 * 60 * 60 * 1000; // 30 days in milliseconds

// The same token always gives the same hash, but a hash cannot be turned back.
function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// Start a session. The token goes to the browser. The database gets only the hash.
async function createSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  await Session.create({
    userId,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + SESSION_LENGTH),
  });
  return token;
}

// Give back the user, or null if the token is wrong or expired.
async function findUserByToken(token) {
  // cookie-parser can turn a cookie that starts with "j:" into an object.
  if (typeof token !== "string") return null;

  const session = await Session.findOne({
    tokenHash: hashToken(token),
    expiresAt: { $gt: new Date() }, // MongoDB can be late to delete old sessions
  });
  if (!session) return null;

  return User.findById(session.userId); // null if the user was deleted
}

async function deleteSession(token) {
  if (typeof token !== "string") return;
  await Session.deleteOne({ tokenHash: hashToken(token) });
}

module.exports = { SESSION_LENGTH, createSession, findUserByToken, deleteSession };
