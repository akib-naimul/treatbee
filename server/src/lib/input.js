const { z } = require("zod");
const formatTaka = require("./formatTaka");
const sendError = require("./sendError");

const MAX_AMOUNT = 1000000000; // poisha. This is 1 crore taka.

// Remove spaces around the text and turn many spaces into one. Then check the length.
const text = (max, emptyMessage, longMessage) =>
  z
    .string(emptyMessage)
    .transform((value) => value.trim().replace(/\s+/g, " "))
    .pipe(z.string().min(1, emptyMessage).max(max, longMessage));

// The name of the person who sends the request.
const myName = text(40, "Please enter your name.", "Your name can have at most 40 characters.");

// The browser makes a new requestId for each new group, bill or payment. If it sends
// the same one again, we know that it is not a second one.
const requestId = z.uuid("Please send a valid requestId.");

// ---------- The same for bills and payments ----------

const amount = z
  .int("Please enter an amount.")
  .min(1, "The amount must be more than 0.")
  .max(MAX_AMOUNT, `The amount can be at most ${formatTaka(MAX_AMOUNT)}.`);

const memberId = z.string("Please choose people from the group.");

const plainDate = z.iso.date("Please choose a real date.");

const note = z
  .string("The note must be text.")
  .trim()
  .max(200, "The note can have at most 200 characters.")
  .default("");

// Send the first problem. Every message says what to fix.
function sendInputError(res, input) {
  sendError(res, 400, "INVALID_INPUT", input.error.issues[0].message);
}

module.exports = {
  text,
  myName,
  requestId,
  amount,
  memberId,
  plainDate,
  note,
  sendInputError,
};
