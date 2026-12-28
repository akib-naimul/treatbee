const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const { startTestServer, WEB_URL } = require("../testHelpers/startTestServer");
const User = require("../src/models/User");
const Session = require("../src/models/Session");
const { createSession } = require("../src/services/sessions");
const { COOKIE_NAME } = require("../src/lib/sessionCookie");

const testServer = startTestServer();

// ---------- Small helpers ----------

// Make a new user with a session. Every user gets a different email.
let count = 0;
async function signIn() {
  count += 1;
  const user = await User.create({
    name: "Nusrat",
    email: `nusrat${count}@example.com`,
    avatarUrl: "https://example.com/nusrat.png",
    googleId: `google-${count}`,
  });
  return { user, token: await createSession(user._id) };
}

const cookie = (value) => ({ Cookie: `${COOKIE_NAME}=${value}` });

const getMe = (headers = {}) => fetch(`${testServer.address}/api/auth/me`, { headers });

const logout = (headers = {}) =>
  fetch(`${testServer.address}/api/auth/logout`, { method: "POST", headers });

async function assertSignedOut(res) {
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { user: null });
}

// ---------- Who is signed in? ----------

test("me: signed out gives null", async () => {
  const res = await getMe();
  assert.equal(res.headers.get("cache-control"), "no-store");
  await assertSignedOut(res);
});

test("me: signed in gives the user, without googleId", async () => {
  const { user, token } = await signIn();
  const res = await getMe(cookie(token));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  // deepEqual also fails if there is any extra field, like googleId.
  assert.deepEqual(await res.json(), {
    user: {
      id: user.id,
      name: "Nusrat",
      email: user.email,
      avatarUrl: "https://example.com/nusrat.png",
    },
  });
});

test("me: a wrong token gives null", async () => {
  await signIn();
  await assertSignedOut(await getMe(cookie("wrong-token")));
});

test("me: an expired session gives null", async () => {
  const { user, token } = await signIn();
  await Session.updateOne({ userId: user._id }, { expiresAt: new Date(Date.now() - 1000) });
  await assertSignedOut(await getMe(cookie(token)));
});

test('me: the cookie j:{"$gt":""} gives null', async () => {
  await signIn(); // there is a session that a bad query could find
  await assertSignedOut(await getMe(cookie(encodeURIComponent('j:{"$gt":""}'))));
});

test("the database never contains the real token", async () => {
  const { user, token } = await signIn();
  const session = await Session.findOne({ userId: user._id });
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  assert.equal(session.tokenHash, hash);

  // Look through everything we saved.
  const collections = await mongoose.connection.db.collections();
  for (const collection of collections) {
    const saved = JSON.stringify(await collection.find().toArray());
    assert.ok(!saved.includes(token), `the token is in ${collection.collectionName}`);
  }
});

// ---------- Logout ----------

test("logout clears the cookie, and the old token stops working", async () => {
  const { token } = await signIn();
  const res = await logout({ ...cookie(token), Origin: WEB_URL });
  assert.equal(res.status, 204);

  // An empty value and a date in the past tell the browser to delete the cookie.
  const setCookie = res.headers.get("set-cookie");
  assert.ok(setCookie.startsWith(`${COOKIE_NAME}=;`));
  assert.match(setCookie, /Expires=Thu, 01 Jan 1970/);

  await assertSignedOut(await getMe(cookie(token)));
});

const badOrigins = [
  ["no Origin", {}],
  ["a wrong Origin", { Origin: "https://evil.example" }],
];

for (const [name, headers] of badOrigins) {
  test(`logout with ${name} gives 403, and the session still works`, async () => {
    const { user, token } = await signIn();
    const res = await logout({ ...cookie(token), ...headers });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BAD_ORIGIN");

    const me = await (await getMe(cookie(token))).json();
    assert.equal(me.user.id, user.id);
  });
}

// ---------- Other rules ----------

test("two users cannot have the same email, even with different capital letters", async () => {
  await User.create({ name: "Rafi", email: "rafi@example.com" });
  await assert.rejects(
    User.create({ name: "Other Rafi", email: "RAFI@Example.com" }),
    { code: 11000 }, // MongoDB's code for "this value already exists"
  );
});

test("broken JSON gives 400", async () => {
  const res = await fetch(`${testServer.address}/api/auth/logout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: WEB_URL },
    body: '{"name": ',
  });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, "BAD_REQUEST");
});
