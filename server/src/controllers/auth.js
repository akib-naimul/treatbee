const { findUserByToken, deleteSession } = require("../services/sessions");
const { COOKIE_NAME, cookieOptions } = require("../lib/sessionCookie");

// Who is signed in?
async function getMe(req, res) {
  res.set("Cache-Control", "no-store"); // never keep a copy of this answer

  const user = await findUserByToken(req.cookies[COOKIE_NAME]);
  if (!user) return res.json({ user: null });

  // Pick the fields one by one, so googleId is never sent.
  res.json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      avatarUrl: user.avatarUrl || null,
    },
  });
}

async function logout(req, res) {
  await deleteSession(req.cookies[COOKIE_NAME]);
  res.clearCookie(COOKIE_NAME, cookieOptions);
  res.status(204).end(); // 204 means: done, nothing to send back
}

module.exports = { getMe, logout };
