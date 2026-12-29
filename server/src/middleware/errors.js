const RuleError = require("../lib/RuleError");
const sendError = require("../lib/sendError");

// No route matched.
function notFound(req, res) {
  res.status(404).json({ error: { code: "NOT_FOUND", message: "This address does not exist." } });
}

// Something went wrong. Express knows this is an error handler because it has 4 inputs.
function handleError(error, req, res, next) {
  // Part of the answer was already sent, so let Express close the connection.
  if (res.headersSent) return next(error);

  // A rule of the app was broken. This message is for the user.
  if (error instanceof RuleError) {
    if (error.retryAfter) res.set("Retry-After", String(error.retryAfter)); // seconds to wait
    return sendError(res, error.status, error.code, error.message);
  }

  // Express gives a 4xx status when the request is wrong, like broken JSON (400)
  // or a body that is too big (413). Keep that status.
  if (error.status >= 400 && error.status < 500) {
    return res.status(error.status).json({
      error: { code: "BAD_REQUEST", message: "We could not read this request." },
    });
  }

  console.error(error); // details are only for us, on the server
  res.status(500).json({
    error: { code: "SERVER_ERROR", message: "Something went wrong. Please try again." },
  });
}

module.exports = { notFound, handleError };
