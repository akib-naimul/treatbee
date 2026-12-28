const { test, mock, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { startTestServer, WEB_URL } = require("../testHelpers/startTestServer");
const googleService = require("../src/services/google");
const { findOrCreateUser } = require("../src/services/users");
const { COOKIE_NAME } = require("../src/lib/sessionCookie");
const User = require("../src/models/User");
const Session = require("../src/models/Session");

process.env.GOOGLE_CLIENT_ID = "test-client-id";
process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";

const testServer = startTestServer();

// ---------- Small helpers ----------

const GOOGLE_COOKIE = "treatbee_google";
const failedUrl = `${WEB_URL}/sign-in?error=google_failed`;

// Keep the real function, because we test it at the end.
const realGetGoogleProfile = googleService.getGoogleProfile;

// In the route tests, Google always answers with this profile.
let googleProfile;
const getGoogleProfile = mock.method(googleService, "getGoogleProfile", async () => googleProfile);
beforeEach(() => {
  googleProfile = null;
  getGoogleProfile.mock.resetCalls();
});

// A new Gmail person each time. `changes` replaces some of the fields.
let count = 0;
function newProfile(changes = {}) {
  count += 1;
  return {
    sub: `google-id-${count}`,
    name: "Nusrat Jahan",
    email: `nusrat${count}@gmail.com`,
    email_verified: true,
    picture: "https://example.com/nusrat.png",
    ...changes,
  };
}

// Open an address like a browser, but do not follow the redirect.
function open(path, cookie) {
  return fetch(`${testServer.address}/api/auth${path}`, {
    redirect: "manual",
    headers: cookie ? { Cookie: cookie } : {},
  });
}

// "name=value; Path=/..." -> "name=value", for the cookie with this name.
function readCookie(res, name) {
  const line = res.headers.getSetCookie().find((text) => text.startsWith(`${name}=`));
  return line && line.split(";")[0];
}

// Step 1: go to Google. Gives back what the browser remembers.
async function start() {
  const res = await open("/google");
  const url = new URL(res.headers.get("location"));
  return { res, url, state: url.searchParams.get("state"), cookie: readCookie(res, GOOGLE_COOKIE) };
}

// Step 2: come back from Google. The Google cookie must always be cleared.
async function callback(query, cookie) {
  const res = await open(`/google/callback?${query}`, cookie);
  assert.equal(res.status, 302);
  assert.equal(readCookie(res, GOOGLE_COOKIE), `${GOOGLE_COOKIE}=`);
  return res;
}

// Both steps together, for one Google profile.
async function signInWithGoogle(profile) {
  googleProfile = profile;
  const { state, cookie } = await start();
  return callback(`state=${state}&code=good-code`, cookie);
}

async function getMe(res) {
  const me = await open("/me", readCookie(res, COOKIE_NAME));
  return (await me.json()).user;
}

function assertSignedIn(res) {
  assert.equal(res.headers.get("location"), WEB_URL);
  assert.ok(readCookie(res, COOKIE_NAME));
}

function assertNotSignedIn(res, error) {
  assert.equal(res.headers.get("location"), `${WEB_URL}/sign-in?error=${error}`);
  assert.equal(readCookie(res, COOKIE_NAME), undefined);
}

// ---------- Going to Google ----------

test("the first redirect goes to Google with state and PKCE", async () => {
  const { res, url, state, cookie } = await start();
  assert.equal(res.status, 302);
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");

  // The cookie has the state and the verifier. Google gets only the verifier's hash.
  const [savedState, verifier] = cookie.split("=")[1].split(".");
  assert.ok(state.length >= 43); // 32 random bytes
  assert.equal(savedState, state);
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    client_id: "test-client-id",
    redirect_uri: `${WEB_URL}/api/auth/google/callback`,
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
  });

  const setCookie = res.headers.get("set-cookie");
  assert.match(setCookie, /; HttpOnly/);
  assert.match(setCookie, /; SameSite=Lax/);
  assert.match(setCookie, /; Path=\/api\/auth\/google;/);
  assert.match(setCookie, /Max-Age=600;/);
});

// ---------- Signing in ----------

test("full flow: a new Gmail user, then me shows name, email and avatarUrl", async () => {
  const profile = newProfile();
  googleProfile = profile;
  const { state, cookie } = await start();
  const res = await callback(`state=${state}&code=good-code`, cookie);
  assertSignedIn(res);

  // Google gets the code together with the verifier from the cookie.
  const verifier = cookie.split(".")[1];
  assert.deepEqual(getGoogleProfile.mock.calls[0].arguments, ["good-code", verifier]);

  const user = await getMe(res);
  assert.deepEqual(user, {
    id: user.id,
    name: "Nusrat Jahan",
    email: profile.email,
    avatarUrl: "https://example.com/nusrat.png",
  });
});

test("an email code user signs in with Google: same user, and a new name", async () => {
  const profile = newProfile();
  const oldUser = await findOrCreateUser(profile.email);

  // Google can send capital letters. It is still the same email.
  const res = await signInWithGoogle({ ...profile, email: profile.email.toUpperCase() });
  assertSignedIn(res);
  const user = await getMe(res);
  assert.equal(user.id, oldUser.id);
  assert.equal(user.name, "Nusrat Jahan");
  assert.equal(user.avatarUrl, profile.picture);
});

test("a name the user chose stays", async () => {
  const profile = newProfile();
  const oldUser = await findOrCreateUser(profile.email);
  await User.updateOne({ _id: oldUser._id }, { name: "Nushu" });

  const user = await getMe(await signInWithGoogle(profile));
  assert.equal(user.id, oldUser.id);
  assert.equal(user.name, "Nushu");
});

test("the same Google account with a changed email is still the same user", async () => {
  const profile = newProfile();
  const first = await getMe(await signInWithGoogle(profile));
  const second = await getMe(await signInWithGoogle({ ...profile, email: "changed@example.com" }));
  assert.deepEqual(second, first);
});

test("a Workspace email with hd works", async () => {
  const profile = newProfile({ email: "rafi@company.example", hd: "company.example" });
  const res = await signInWithGoogle(profile);
  assertSignedIn(res);
  assert.equal((await getMe(res)).email, "rafi@company.example");
});

test("two callbacks at the same time make only one user", async () => {
  for (let round = 1; round <= 10; round++) {
    const profile = newProfile();
    const answers = await Promise.all([signInWithGoogle(profile), signInWithGoogle(profile)]);
    answers.forEach(assertSignedIn);

    const [first, second] = await Promise.all(answers.map(getMe));
    assert.equal(first.id, second.id, `round ${round}`);
    assert.equal(await User.countDocuments({ email: profile.email }), 1, `round ${round}`);
  }
});

test("if the other callback makes the user first, we use that user", async (t) => {
  const profile = newProfile();
  const first = await getMe(await signInWithGoogle(profile));

  // The test above does this only sometimes, so here we make it happen every time:
  // we look too early and find nobody, then MongoDB says the email is already used.
  t.mock.method(User, "findOne").mock.mockImplementationOnce(async () => null);
  t.mock.method(User, "findOneAndUpdate").mock.mockImplementationOnce(async () => {
    throw Object.assign(new Error("duplicate"), { code: 11000 });
  });

  const res = await signInWithGoogle(profile);
  assertSignedIn(res);
  assert.equal((await getMe(res)).id, first.id);
});

// ---------- Sign-ins that must not work ----------

// Each one gets the real state and cookie, and gives back the query and cookie to send.
const badStates = [
  ["wrong state", ({ cookie }) => ["state=wrong&code=good-code", cookie]],
  ["missing state", ({ cookie }) => ["code=good-code", cookie]],
  ["state sent twice", ({ state, cookie }) => [`state=${state}&state=${state}&code=good-code`, cookie]],
  ["no cookie", ({ state }) => [`state=${state}&code=good-code`]],
];

for (const [name, change] of badStates) {
  test(`${name}: google_failed, and we never ask Google`, async () => {
    googleProfile = newProfile(); // this profile would work with the right state
    const sessionsBefore = await Session.countDocuments();

    const res = await callback(...change(await start()));

    assertNotSignedIn(res, "google_failed");
    assert.equal(await Session.countDocuments(), sessionsBefore);
    assert.equal(getGoogleProfile.mock.callCount(), 0);
  });
}

test("the user says no: google_cancelled", async () => {
  const { state, cookie } = await start();
  const res = await callback(`state=${state}&error=access_denied`, cookie);
  assertNotSignedIn(res, "google_cancelled");
  assert.equal(getGoogleProfile.mock.callCount(), 0);
});

const unsureProfiles = [
  ["an unverified email", { email_verified: false }],
  ["a verified email that is not Gmail and has no hd", { email: "sadia@example.com" }],
];

for (const [name, changes] of unsureProfiles) {
  test(`${name}: use_email_code, and no new user`, async () => {
    const profile = newProfile(changes);
    assertNotSignedIn(await signInWithGoogle(profile), "use_email_code");
    assert.equal(await User.countDocuments({ email: profile.email }), 0);
  });
}

test("an email that already has another googleId: google_failed, and nothing changes", async () => {
  const profile = newProfile();
  await signInWithGoogle(profile);
  const before = await User.findOne({ email: profile.email }).lean();
  const usersBefore = await User.countDocuments();

  const other = newProfile({ email: profile.email, name: "Someone Else", picture: "https://example.com/x.png" });
  assertNotSignedIn(await signInWithGoogle(other), "google_failed");

  assert.deepEqual(await User.findOne({ email: profile.email }).lean(), before);
  assert.equal(await User.countDocuments(), usersBefore);
});

// ---------- google.js itself, with a fake fetch ----------

test("getGoogleProfile trades the code, then reads the profile", async (t) => {
  const answers = [{ access_token: "secret-token" }, { sub: "google-id" }];
  const fakeFetch = t.mock.method(globalThis, "fetch", async () => Response.json(answers.shift()));

  assert.deepEqual(await realGetGoogleProfile("good-code", "my-verifier"), { sub: "google-id" });

  const [tokenCall, profileCall] = fakeFetch.mock.calls.map((call) => call.arguments);
  assert.equal(tokenCall[0], "https://oauth2.googleapis.com/token");
  assert.equal(tokenCall[1].method, "POST");
  assert.deepEqual(Object.fromEntries(tokenCall[1].body), {
    grant_type: "authorization_code",
    code: "good-code",
    code_verifier: "my-verifier",
    client_id: "test-client-id",
    client_secret: "test-client-secret",
    redirect_uri: `${WEB_URL}/api/auth/google/callback`,
  });
  assert.equal(profileCall[0], "https://openidconnect.googleapis.com/v1/userinfo");
  assert.equal(profileCall[1].headers.Authorization, "Bearer secret-token");
  assert.ok(tokenCall[1].signal instanceof AbortSignal); // the 10 second timeout
  assert.ok(profileCall[1].signal instanceof AbortSignal);
});

// The error texts contain our secrets on purpose, to prove that we never log them.
const googleProblems = [
  ["no answer", async () => { throw new TypeError("failed: good-code test-client-secret"); }],
  ["status 500", async () => new Response("good-code test-client-secret", { status: 500 })],
  ["not JSON", async () => new Response("good-code test-client-secret")],
];

for (const [name, answer] of googleProblems) {
  test(`Google is down (${name}): google_failed, and no secrets in the logs`, async (t) => {
    const { state, cookie } = await start();

    // Use the real function now. Requests to our own server still work.
    getGoogleProfile.mock.mockImplementationOnce(realGetGoogleProfile);
    const realFetch = fetch;
    t.mock.method(globalThis, "fetch", (url, options) =>
      url.startsWith(testServer.address) ? realFetch(url, options) : answer(),
    );
    const logs = [];
    for (const method of ["log", "warn", "error"]) {
      t.mock.method(console, method, (...parts) => logs.push(...parts.map(String)));
    }

    const res = await callback(`state=${state}&code=good-code`, cookie);

    assert.equal(res.headers.get("location"), failedUrl);
    assert.equal(readCookie(res, COOKIE_NAME), undefined);
    assert.ok(logs.length > 0); // we do log that something went wrong
    assert.doesNotMatch(logs.join("\n"), /good-code|test-client-secret/);
  });
}

// ---------- Back to the join page ----------

const TOKEN = "aB3_-".repeat(9).slice(0, 43); // it looks like a real invite token
const JOIN_PAGE = `/join/${TOKEN}`;

// Go to Google with this query, and come back.
async function startWith(query, callbackQuery = "code=good-code") {
  const res = await open(`/google?${query}`);
  const state = new URL(res.headers.get("location")).searchParams.get("state");
  return callback(`state=${state}&${callbackQuery}`, readCookie(res, GOOGLE_COOKIE));
}

const joinPageError = (error) =>
  `${WEB_URL}/sign-in?error=${error}&next=${encodeURIComponent(JOIN_PAGE)}`;

test("next: after signing in, the user is back on the join page", async () => {
  googleProfile = newProfile();
  const res = await startWith(`next=${encodeURIComponent(JOIN_PAGE)}`);
  assert.equal(res.headers.get("location"), WEB_URL + JOIN_PAGE);
  assert.ok(readCookie(res, COOKIE_NAME));
});

test("next: every error keeps it, so the user can try again", async (t) => {
  const query = `next=${JOIN_PAGE}`;

  const cancelled = await startWith(query, "error=access_denied");
  assert.equal(cancelled.headers.get("location"), joinPageError("google_cancelled"));

  const noCode = await startWith(query, "");
  assert.equal(noCode.headers.get("location"), joinPageError("google_failed"));

  googleProfile = newProfile({ email_verified: false });
  const refused = new URL((await startWith(query)).headers.get("location"));
  assert.equal(refused.searchParams.get("next"), JOIN_PAGE);

  t.mock.method(console, "error", () => {}); // keep the test output clean
  getGoogleProfile.mock.mockImplementationOnce(async () => {
    throw new Error("Google is down");
  });
  assert.equal((await startWith(query)).headers.get("location"), joinPageError("google_failed"));

  // A wrong state, but the cookie still knows the page.
  const cookie = readCookie(await open(`/google?${query}`), GOOGLE_COOKIE);
  const wrongState = await callback("state=wrong&code=good-code", cookie);
  assert.equal(wrongState.headers.get("location"), joinPageError("google_failed"));
});

test("next: it also stays when Google is not set up", async () => {
  const saved = process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_ID;
  try {
    const res = await open(`/google?next=${JOIN_PAGE}`);
    assert.equal(res.headers.get("location"), joinPageError("google_failed"));
  } finally {
    process.env.GOOGLE_CLIENT_ID = saved;
  }
});

const badNexts = [
  ["another website", "next=https://evil.example"],
  ["another website without https", "next=//evil.example"],
  ["another page", "next=/join/../profile"],
  ["a short token", "next=/join/short"],
  ["a long token", `next=${JOIN_PAGE}A`],
  ["something after the token", `next=${encodeURIComponent(`${JOIN_PAGE}?x=1`)}`],
  ["a new line after the token", `next=${JOIN_PAGE}%0A`],
  ["something before the page", `next=https://evil.example${JOIN_PAGE}`],
  ["sent twice", `next=${JOIN_PAGE}&next=${JOIN_PAGE}`],
  ["an object", `next[a]=${JOIN_PAGE}`],
];

for (const [name, query] of badNexts) {
  test(`next is ignored: ${name}`, async () => {
    googleProfile = newProfile();
    assertSignedIn(await startWith(query)); // the normal home page
    assertNotSignedIn(await startWith(query, "error=access_denied"), "google_cancelled");
  });
}

test("next: a changed cookie cannot send the user to another website", async () => {
  googleProfile = newProfile();
  const { state, cookie } = await start();
  const [savedState, verifier] = cookie.split(".");
  const changed = `${savedState}.${verifier}.${encodeURIComponent("//evil")}`;
  assertSignedIn(await callback(`state=${state}&code=good-code`, changed));
});
