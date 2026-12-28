const crypto = require("node:crypto");

// Google sends the user back to this address. It must also be saved in Google Cloud.
const getRedirectUri = () => `${process.env.WEB_URL}/api/auth/google/callback`;

// The address of Google's sign-in page.
function getGoogleUrl(state, verifier) {
  // PKCE: Google sees only the hash now. We show the verifier itself later.
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");

  const query = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: getRedirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account", // always let the user pick an account
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${query}`;
}

// Send one request to Google and read the JSON answer.
async function askGoogle(step, url, options) {
  let problem;
  try {
    const res = await fetch(url, { ...options, signal: AbortSignal.timeout(10000) }); // 10 seconds
    if (res.ok) return await res.json();
    problem = `status ${res.status}`;
  } catch (error) {
    problem = error.name; // not error.message, because it could contain a code or token
  }
  throw new Error(`${step} failed: ${problem}`);
}

// Trade the code for the user's Google profile. We never save Google's tokens.
async function getGoogleProfile(code, verifier) {
  const tokens = await askGoogle("Google token", "https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: getRedirectUri(),
    }),
  });

  return askGoogle("Google profile", "https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
}

module.exports = { getGoogleUrl, getGoogleProfile };
