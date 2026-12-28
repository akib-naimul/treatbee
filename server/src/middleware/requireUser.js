const { findUserByToken } = require("../services/sessions");
const { COOKIE_NAME } = require("../lib/sessionCookie");
const sendError = require("../lib/sendError");

// Only signed-in users can continue. The user is then in req.user.
async function requireUser(req, res, next) {
  const user = await findUserByToken(req.cookies[COOKIE_NAME]);
  if (!user) return sendError(res, 401, "NOT_SIGNED_IN", "Please sign in first.");

  req.user = user;
  next();
}

module.exports = requireUser;
