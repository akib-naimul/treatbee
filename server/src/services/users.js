const User = require("../models/User");

// The first name of a user who signed in with an email code.
const nameFromEmail = (email) => email.split("@")[0];

// Find the user with this email, or make a new one. It is one step in the
// database, so the same email can never become two users.
function findOrCreateUser(email) {
  return User.findOneAndUpdate(
    { email },
    { $setOnInsert: { name: nameFromEmail(email) } }, // only for a new user
    { upsert: true, returnDocument: "after" }, // give back the saved user
  );
}

// Can we trust that this Google user really owns the email?
// Google is sure only for Gmail, and for Workspace accounts (they have "hd").
function isGoogleSure(profile, email) {
  return profile.email_verified === true && (email.endsWith("@gmail.com") || Boolean(profile.hd));
}

// Find or make the user for a Google profile.
// Gives back { user }, or { error } with a code for the sign-in page.
async function findOrCreateGoogleUser(profile) {
  // sub is Google's id for this person. It never changes. Without this check,
  // an empty sub could match a user who has no googleId.
  if (typeof profile.sub !== "string" || !profile.sub) throw new Error("Google sent no user id");

  const knownUser = await User.findOne({ googleId: profile.sub });
  if (knownUser) return { user: knownUser };

  const email = String(profile.email || "").trim().toLowerCase();
  if (!isGoogleSure(profile, email)) return { error: "use_email_code" };

  const googleName = profile.name || nameFromEmail(email);
  const changes = { googleId: profile.sub };
  if (profile.picture) changes.avatarUrl = profile.picture;

  let user;
  try {
    // One step: connect Google to the user with this email, or make a new user.
    // null also matches a user with no googleId.
    user = await User.findOneAndUpdate(
      { email, googleId: { $in: [null, profile.sub] } },
      { $set: changes, $setOnInsert: { name: googleName } },
      { upsert: true, returnDocument: "after" },
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    // The email is already used. Maybe this same person signed in twice at the
    // same moment. If not, the email belongs to a different Google account.
    const sameUser = await User.findOne({ googleId: profile.sub });
    return sameUser ? { user: sameUser } : { error: "google_failed" };
  }

  // Change the name only if it is still the part of the email before @.
  const renamedUser = await User.findOneAndUpdate(
    { _id: user._id, name: nameFromEmail(email) },
    { $set: { name: googleName } },
    { returnDocument: "after" },
  );
  return { user: renamedUser || user };
}

// An email code user has no real name yet. When we learn it, use it.
// A name that is not the part of the email before @ stays the same.
function replaceEmailName(user, name, session) {
  return User.updateOne(
    { _id: user._id, name: nameFromEmail(user.email) },
    { $set: { name } },
    { session },
  );
}

module.exports = { replaceEmailName, findOrCreateUser, findOrCreateGoogleUser };
