const crypto = require("node:crypto");
const googleService = require("../services/google"); // the whole object, so tests can replace getGoogleProfile
const { createSession } = require("../services/sessions");
const { findOrCreateGoogleUser } = require("../services/users");
const { COOKIE_NAME, cookieOptions } = require("../lib/sessionCookie");

// This cookie remembers the state and the verifier while the user is at Google.
const GOOGLE_COOKIE_NAME = "treatbee_google";

const googleCookieOptions = {
  httpOnly: true, // JavaScript on the page cannot read it
  sameSite: "lax", // the browser still sends it when Google sends the user back
  path: "/api/auth/google", // only sent to the two Google routes
  maxAge: 10 * 60 * 1000, // 10 minutes
  secure: process.env.NODE_ENV === "production", // HTTPS only on the live site
};

const randomText = () => crypto.randomBytes(32).toString("base64url");

// Send the user to the sign-in page, which shows a friendly message.
function redirectWithError(res, error) {
  res.redirect(`${process.env.WEB_URL}/sign-in?error=${error}`);
}

// Step 1: send the user to Google.
function startGoogle(req, res) {
  res.set("Cache-Control", "no-store"); // every sign-in needs a new state

  // On our own computer we can work without Google.
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return redirectWithError(res, "google_failed");
  }

  const state = randomText();
  const verifier = randomText();
  // randomText never contains a dot, so we can split the two later.
  res.cookie(GOOGLE_COOKIE_NAME, `${state}.${verifier}`, googleCookieOptions);
  res.redirect(googleService.getGoogleUrl(state, verifier));
}

// Step 2: Google sends the user back to us.
async function finishGoogle(req, res) {
  res.set("Cache-Control", "no-store");
  res.clearCookie(GOOGLE_COOKIE_NAME, googleCookieOptions); // it works only once

  // Did this browser start the sign-in? The state must be the same as in the cookie.
  const { state, code, error } = req.query;
  const [savedState, verifier] = String(req.cookies[GOOGLE_COOKIE_NAME] || "").split(".");
  if (typeof state !== "string" || !state || !verifier || state !== savedState) {
    return redirectWithError(res, "google_failed");
  }

  if (error === "access_denied") return redirectWithError(res, "google_cancelled");
  if (typeof code !== "string" || !code) return redirectWithError(res, "google_failed");

  try {
    const profile = await googleService.getGoogleProfile(code, verifier);
    const result = await findOrCreateGoogleUser(profile);
    if (result.error) return redirectWithError(res, result.error);

    const token = await createSession(result.user._id);
    res.cookie(COOKIE_NAME, token, cookieOptions);
    res.redirect(process.env.WEB_URL);
  } catch (problem) {
    console.error("Google sign-in failed:", problem.message);
    redirectWithError(res, "google_failed");
  }
}

module.exports = { startGoogle, finishGoogle };
