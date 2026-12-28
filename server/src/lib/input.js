const { z } = require("zod");
const sendError = require("./sendError");

// Remove spaces around the text and turn many spaces into one. Then check the length.
const text = (max, emptyMessage, longMessage) =>
  z
    .string(emptyMessage)
    .transform((value) => value.trim().replace(/\s+/g, " "))
    .pipe(z.string().min(1, emptyMessage).max(max, longMessage));

// The name of the person who sends the request.
const myName = text(40, "Please enter your name.", "Your name can have at most 40 characters.");

// The browser makes a new requestId for each new group or bill. If it sends the same
// one again, we know that it is not a second group or bill.
const requestId = z.uuid("Please send a valid requestId.");

// Send the first problem. Every message says what to fix.
function sendInputError(res, input) {
  sendError(res, 400, "INVALID_INPUT", input.error.issues[0].message);
}

module.exports = { text, myName, requestId, sendInputError };
