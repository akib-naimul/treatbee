const crypto = require("node:crypto");
const googleService = require("../services/google"); // the whole object, so tests can replace getGoogleProfile
const { createSession } = require("../services/sessions");
const { findOrCreateGoogleUser } = require("../services/users");
const { COOKIE_NAME, cookieOptions } = require("../lib/sessionCookie");

// This cookie remembers the state, the verifier and the next page while the user is at Google.
const GOOGLE_COOKIE_NAME = "treatbee_google";

const googleCookieOptions = {
  httpOnly: true, // JavaScript on the page cannot read it
  sameSite: "lax", // the browser still sends it when Google sends the user back
  path: "/api/auth/google", // only sent to the two Google routes
  maxAge: 10 * 60 * 1000, // 10 minutes
  secure: process.env.NODE_ENV === "production", // HTTPS only on the live site
};

const randomText = () => crypto.randomBytes(32).toString("base64url");

// Where to go after signing in. We accept only a join page and ignore everything else,
// so nobody can use our link to send people to another website.
const JOIN_PAGE = /^\/join\/[A-Za-z0-9_-]{43}$/;
const cleanNext = (next) => (typeof next === "string" && JOIN_PAGE.test(next) ? next : "");

// Send the user to the sign-in page, which shows a friendly message.
function redirectWithError(res, error, next) {
  const nextPart = next ? `&next=${encodeURIComponent(next)}` : "";
  res.redirect(`${process.env.WEB_URL}/sign-in?error=${error}${nextPart}`);
}

// Step 1: send the user to Google.
function startGoogle(req, res) {
  res.set("Cache-Control", "no-store"); // every sign-in needs a new state

  const next = cleanNext(req.query.next);

  // On our own computer we can work without Google.
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return redirectWithError(res, "google_failed", next);
  }

  const state = randomText();
  const verifier = randomText();
  // None of the three can contain a dot, so we can split them later.
  res.cookie(GOOGLE_COOKIE_NAME, `${state}.${verifier}.${next}`, googleCookieOptions);
  res.redirect(googleService.getGoogleUrl(state, verifier));
}

// Step 2: Google sends the user back to us.
async function finishGoogle(req, res) {
  res.set("Cache-Control", "no-store");
  res.clearCookie(GOOGLE_COOKIE_NAME, googleCookieOptions); // it works only once

  // Did this browser start the sign-in? The state must be the same as in the cookie.
  const { state, code, error } = req.query;
  const cookieParts = String(req.cookies[GOOGLE_COOKIE_NAME] || "").split(".");
  const [savedState, verifier] = cookieParts;
  const next = cleanNext(cookieParts[2]);
  if (typeof state !== "string" || !state || !verifier || state !== savedState) {
    return redirectWithError(res, "google_failed", next);
  }

  if (error === "access_denied") return redirectWithError(res, "google_cancelled", next);
  if (typeof code !== "string" || !code) return redirectWithError(res, "google_failed", next);

  try {
    const profile = await googleService.getGoogleProfile(code, verifier);
    const result = await findOrCreateGoogleUser(profile);
    if (result.error) return redirectWithError(res, result.error, next);

    const token = await createSession(result.user._id);
    res.cookie(COOKIE_NAME, token, cookieOptions);
    res.redirect(process.env.WEB_URL + next);
  } catch (problem) {
    console.error("Google sign-in failed:", problem.message);
    redirectWithError(res, "google_failed", next);
  }
}

module.exports = { startGoogle, finishGoogle };
