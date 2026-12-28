const User = require("../models/User");

// Find the user with this email, or make a new one. It is one step in the
// database, so the same email can never become two users.
function findOrCreateUser(email) {
  return User.findOneAndUpdate(
    { email },
    { $setOnInsert: { name: email.split("@")[0] } }, // only for a new user
    { upsert: true, returnDocument: "after" }, // give back the saved user
  );
}

module.exports = { findOrCreateUser };
