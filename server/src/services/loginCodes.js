const crypto = require("node:crypto");
const LoginCode = require("../models/LoginCode");

const MINUTE = 60 * 1000; // in milliseconds
const MAX_ATTEMPTS = 5; // tries for one code
const MAX_CODES = 5; // codes for one email, until 1 hour passes with no new code

// Without CODE_SECRET, nobody can make this hash or guess the code from it.
function hashCode(email, code) {
  return crypto.createHmac("sha256", process.env.CODE_SECRET).update(email + code).digest("hex");
}

// Make a new code. Gives back null if this email must wait.
async function createCode(email) {
  const code = String(crypto.randomInt(1000000)).padStart(6, "0"); // 000000 to 999999
  const now = Date.now();

  try {
    // One step, so many requests at the same time cannot make more than one code.
    await LoginCode.updateOne(
      { email, sentAt: { $lt: new Date(now - MINUTE) }, sendCount: { $lt: MAX_CODES } },
      {
        $set: {
          codeHash: hashCode(email, code),
          sentAt: new Date(now),
          attempts: 0,
          expiresAt: new Date(now + 10 * MINUTE),
          deleteAt: new Date(now + 60 * MINUTE), // always later than expiresAt
        },
        $inc: { sendCount: 1 },
      },
      { upsert: true }, // add the document if nothing matches
    );
  } catch (error) {
    // The email is there but over a limit. MongoDB tried to add it a second time,
    // and the unique index said no.
    if (error.code === 11000) return null;
    throw error;
  }
  return code;
}

// The email was not sent, so do not make the user wait 60 seconds.
// sendCount stays the same, so the limit of 5 codes still works.
async function skipWait(email) {
  await LoginCode.updateOne({ email }, { $set: { sentAt: new Date(0) } });
}

// Is this the right code? A right code works only once.
async function checkCode(email, code) {
  // Step 1: count this try first, so nobody can get more than 5.
  const loginCode = await LoginCode.findOneAndUpdate(
    { email, attempts: { $lt: MAX_ATTEMPTS }, expiresAt: { $gt: new Date() } },
    { $inc: { attempts: 1 } },
  );
  if (!loginCode) return false;

  // Step 2: remove the hash if it matches. Only one request can remove it.
  const result = await LoginCode.updateOne(
    { _id: loginCode._id, codeHash: hashCode(email, code) },
    { $unset: { codeHash: 1 } },
  );
  return result.modifiedCount === 1;
}

module.exports = { createCode, skipWait, checkCode };
