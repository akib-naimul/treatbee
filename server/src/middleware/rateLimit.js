const RateLimit = require("../models/RateLimit");
const RuleError = require("../lib/RuleError");
const visitorHash = require("../lib/visitorHash");

const HOUR = 60 * 60 * 1000; // in milliseconds
const DAY = 24 * HOUR;

// Many people in Bangladesh share one mobile address, so these are not very low.
// They are for one address in one hour.
const LIMITS = {
  "code-send": 20,
  "code-verify": 60,
  "join-open": 300,
  "join-post": 60,
};

// All visitors together. Resend allows 100 emails in one day.
const EMAILS_PER_DAY = 90;

// The hour or the day we are in now. A new one starts at a full hour, or at midnight UTC.
// Resend also starts its new day at midnight UTC.
function getPeriod(length) {
  const number = Math.floor(Date.now() / length);
  return { number, end: (number + 1) * length };
}

// Add 1 and give back the new number. It is one step in the database, so with many requests
// at the same moment, every request gets a different number.
async function addOne(name, period) {
  const add = () =>
    RateLimit.findOneAndUpdate(
      { key: `${name} ${period.number}` },
      { $inc: { count: 1 }, $setOnInsert: { deleteAt: new Date(period.end) } },
      { upsert: true, returnDocument: "after" }, // make the document if it is not there yet
    );

  try {
    return (await add()).count;
  } catch (error) {
    if (error.code !== 11000) throw error;
    // Two requests wanted to make the first document. The other one was faster,
    // so now the document is there and we can add to it.
    return (await add()).count;
  }
}

// The error for the user. Browsers and programs can read the seconds in Retry-After.
function tooMany(message, period) {
  const error = new RuleError(429, "TOO_MANY_REQUESTS", message);
  error.retryAfter = Math.ceil((period.end - Date.now()) / 1000);
  return error;
}

// Use this in a route. Example: router.post("/code/send", rateLimit("code-send"), sendCode)
function rateLimit(name) {
  return async function checkLimit(req, res, next) {
    const period = getPeriod(HOUR);
    const count = await addOne(`${name} ${visitorHash(req.visitorIp)}`, period);
    if (count <= LIMITS[name]) return next();

    const minutes = Math.ceil((period.end - Date.now()) / 60000);
    const wait = minutes === 1 ? "1 minute" : `${minutes} minutes`;
    throw tooMany(
      `Too many tries from your internet connection. Please wait ${wait} and try again.`,
      period,
    );
  };
}

const noMoreEmails = (period) =>
  tooMany(
    "We cannot send more codes today. Please sign in with Google, or try again tomorrow.",
    period,
  );

// Only look, do not count: may we still send emails today?
async function checkDailyEmails() {
  const period = getPeriod(DAY);
  const today = await RateLimit.findOne({ key: `emails ${period.number}` });
  if (today?.count >= EMAILS_PER_DAY) throw noMoreEmails(period);
}

// Count one email. Call this just before we send it.
async function countDailyEmail() {
  const period = getPeriod(DAY);
  if ((await addOne("emails", period)) > EMAILS_PER_DAY) throw noMoreEmails(period);
}

module.exports = { rateLimit, checkDailyEmails, countDailyEmail };
