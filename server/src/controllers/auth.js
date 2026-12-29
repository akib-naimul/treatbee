const { z } = require("zod");
const { createSession, findUserByToken, deleteSession } = require("../services/sessions");
const { createCode, skipWait, checkCode } = require("../services/loginCodes");
const { findOrCreateUser } = require("../services/users");
const emailService = require("../services/email"); // the whole object, so tests can replace sendCodeEmail
const { COOKIE_NAME, cookieOptions } = require("../lib/sessionCookie");
const sendError = require("../lib/sendError");
const { checkDailyEmails, countDailyEmail } = require("../middleware/rateLimit");

// ---------- What the browser may send ----------

// Remove spaces, use small letters, then check that it looks like an email.
const emailInput = z.string().trim().toLowerCase().pipe(z.email().max(254));

const sendCodeInput = z.object({ email: emailInput });
const verifyCodeInput = z.object({
  email: emailInput,
  code: z.string().trim().regex(/^\d{6}$/), // exactly 6 digits
});

// ---------- Small helpers ----------

// The user we show to the browser. We pick the fields one by one, so googleId is never sent.
function toPublicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    avatarUrl: user.avatarUrl || null,
  };
}

// ---------- Routes ----------

// Who is signed in?
async function getMe(req, res) {
  res.set("Cache-Control", "no-store"); // never keep a copy of this answer

  const user = await findUserByToken(req.cookies[COOKIE_NAME]);
  res.json({ user: user ? toPublicUser(user) : null });
}

async function logout(req, res) {
  await deleteSession(req.cookies[COOKIE_NAME]);
  res.clearCookie(COOKIE_NAME, cookieOptions);
  res.status(204).end(); // 204 means: done, nothing to send back
}

// Step 1 of signing in: email a code.
async function sendCode(req, res) {
  const input = sendCodeInput.safeParse(req.body);
  if (!input.success) {
    return sendError(res, 400, "INVALID_INPUT", "Please enter a correct email address.");
  }
  const { email } = input.data;

  // Look first. A new code would stop the last one from working, but we could not send it.
  await checkDailyEmails();
  const code = await createCode(email);
  if (!code) {
    return sendError(res, 429, "TOO_MANY_CODES", "Please wait a little before you ask for a new code.");
  }

  await countDailyEmail(); // only now, because only now we really send an email
  try {
    await emailService.sendCodeEmail(email, code);
  } catch (error) {
    console.error("The code email was not sent:", error.message);
    await skipWait(email);
    return sendError(res, 502, "EMAIL_FAILED", "We could not send the email. Please try again.");
  }

  // The same answer for new and old users, so nobody can find out who has an account.
  res.json({ ok: true });
}

// Step 2 of signing in: check the code and start a session.
async function verifyCode(req, res) {
  const input = verifyCodeInput.safeParse(req.body);
  if (!input.success) {
    return sendError(res, 400, "INVALID_INPUT", "Please enter your email and the 6-digit code.");
  }
  const { email, code } = input.data;

  // Always the same message, so a stranger does not learn what was wrong.
  if (!(await checkCode(email, code))) {
    return sendError(res, 400, "INVALID_CODE", "This code does not work. Check the numbers, or ask for a new one.");
  }

  const user = await findOrCreateUser(email);
  const token = await createSession(user._id);
  res.cookie(COOKIE_NAME, token, cookieOptions);
  res.json({ user: toPublicUser(user) });
}

module.exports = { getMe, logout, sendCode, verifyCode };
