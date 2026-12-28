const { SESSION_LENGTH } = require("../services/sessions");

// The cookie name and options, in one place.
const COOKIE_NAME = "treatbee_session";

const cookieOptions = {
  httpOnly: true, // JavaScript on the page cannot read it
  sameSite: "lax", // other websites cannot send it with their POST requests
  path: "/",
  maxAge: SESSION_LENGTH, // 30 days, the same as the session
  secure: process.env.NODE_ENV === "production", // HTTPS only on the live site
};

module.exports = { COOKIE_NAME, cookieOptions };
