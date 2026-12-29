const { test, mock, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const path = require("node:path");
const { startTestServer, signInTestUser, WEB_URL } = require("../testHelpers/startTestServer");
const emailService = require("../src/services/email");
const { createGroup } = require("../src/services/groups");
const Group = require("../src/models/Group");
const LoginCode = require("../src/models/LoginCode");
const RateLimit = require("../src/models/RateLimit");
const visitorHash = require("../src/lib/visitorHash");

const testServer = startTestServer();

// ---------- Small helpers ----------

const SECRET = "a-test-secret-with-more-than-32-characters";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// Catch every email here. The real sendCodeEmail never runs in these tests.
let sentEmails = [];
const sendCodeEmail = mock.method(emailService, "sendCodeEmail", async (email, code) => {
  sentEmails.push({ email, code });
});

beforeEach(() => {
  sentEmails = [];
  process.env.PROXY_SECRET = SECRET;
  // Stop the clock in the middle of the next hour. If not, a test that runs exactly when
  // a new hour starts would begin to count from 0 again.
  const now = (Math.floor(Date.now() / HOUR) + 1.5) * HOUR;
  mock.timers.enable({ apis: ["Date"], now });
});

afterEach(() => {
  mock.timers.reset();
  delete process.env.PROXY_SECRET;
  delete process.env.NODE_ENV;
});

// The headers that web/proxy.js adds for a visitor with this address.
const from = (ip) => ({ "x-proxy-secret": SECRET, "x-visitor-ip": ip });

function ask(url, { method = "GET", body, headers = {} } = {}) {
  return fetch(`${testServer.address}/api${url}`, {
    method,
    headers: { "Content-Type": "application/json", Origin: WEB_URL, ...headers },
    body: body && JSON.stringify(body),
  });
}

let count = 0;
const newEmail = () => `limit${(count += 1)}@example.com`;

const send = (headers, email = newEmail()) =>
  ask("/auth/code/send", { method: "POST", body: { email }, headers });
const verify = (headers) =>
  ask("/auth/code/verify", { method: "POST", body: { email: "a@example.com", code: "123456" }, headers });
const openLink = (headers) => ask("/join/wrong-token", { headers });

// Send many requests at the same moment and count the answers: { 200: 20, 429: 5 }
// At most 100 together, because Windows refuses more new connections than about 200.
async function many(number, sendOne) {
  const result = {};
  for (let left = number; left > 0; left -= 100) {
    const answers = await Promise.all(Array.from({ length: Math.min(left, 100) }, sendOne));
    for (const { status } of answers) result[status] = (result[status] || 0) + 1;
  }
  return result;
}

async function assertTooMany(res, message, seconds) {
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("retry-after"), String(seconds));
  const { error } = await res.json();
  assert.deepEqual(error, { code: "TOO_MANY_REQUESTS", message });
}

const WAIT_30 = "Too many tries from your internet connection. Please wait 30 minutes and try again.";
const NO_MORE_EMAILS =
  "We cannot send more codes today. Please sign in with Google, or try again tomorrow.";

const emailsToday = async () =>
  (await RateLimit.findOne({ key: `emails ${Math.floor(Date.now() / DAY)}` }))?.count ?? 0;
const setEmailsToday = (number) =>
  RateLimit.create({
    key: `emails ${Math.floor(Date.now() / DAY)}`,
    count: number,
    deleteAt: new Date(Date.now() + DAY),
  });

// ---------- The limits for one address, with all requests at the same moment ----------

test("ask for a code: 20 in one hour, and another address is not blocked", async () => {
  assert.deepEqual(await many(30, () => send(from("203.0.113.1"))), { 200: 20, 429: 10 });
  assert.equal(sentEmails.length, 20);
  await assertTooMany(await send(from("203.0.113.1")), WAIT_30, 1800);
  assert.equal((await send(from("203.0.113.2"))).status, 200);
});

test("check a code: 60 in one hour", async () => {
  assert.deepEqual(await many(70, () => verify(from("203.0.113.1"))), { 400: 60, 429: 10 });
  await assertTooMany(await verify(from("203.0.113.1")), WAIT_30, 1800);
  assert.equal((await verify(from("203.0.113.2"))).status, 400);
});

test("open an invite link: 300 in one hour", async () => {
  assert.deepEqual(await many(310, () => openLink(from("203.0.113.1"))), { 404: 300, 429: 10 });
  await assertTooMany(await openLink(from("203.0.113.1")), WAIT_30, 1800);
  assert.equal((await openLink(from("203.0.113.2"))).status, 404);
});

test("join a group: 60 in one hour", async () => {
  const { user, cookie } = await signInTestUser();
  const { group } = await createGroup(user, { name: "Trip", myName: "Nusrat", people: ["Rafi"] });
  const { inviteToken } = await Group.findById(group.id);
  const join = (ip) =>
    ask(`/join/${inviteToken}`, {
      method: "POST",
      body: { name: "Me" },
      headers: { ...from(ip), Cookie: cookie },
    });

  assert.deepEqual(await many(65, () => join("203.0.113.1")), { 200: 60, 429: 5 });
  await assertTooMany(await join("203.0.113.1"), WAIT_30, 1800);
  assert.equal((await join("203.0.113.2")).status, 200);
});

test("the limits do not count together", async () => {
  await many(20, () => send(from("203.0.113.1")));
  assert.equal((await send(from("203.0.113.1"))).status, 429);
  assert.equal((await verify(from("203.0.113.1"))).status, 400);
  assert.equal((await openLink(from("203.0.113.1"))).status, 404);

  // Opening 25 links does not use up the 20 codes.
  await many(25, () => openLink(from("203.0.113.2")));
  assert.equal((await send(from("203.0.113.2"))).status, 200);
});

test("the next hour starts at 0 again, and the message says how long to wait", async () => {
  await many(20, () => send(from("203.0.113.1")));
  mock.timers.setTime(Date.now() + 29 * 60 * 1000);
  const message = WAIT_30.replace("30 minutes", "1 minute");
  await assertTooMany(await send(from("203.0.113.1")), message, 60);

  mock.timers.setTime(Date.now() + 60 * 1000);
  assert.equal((await send(from("203.0.113.1"))).status, 200);
});

// ---------- All emails of one day ----------

test("90 emails in one day, also when many people ask at the same moment", async () => {
  await setEmailsToday(80);
  let visitor = 0;
  const answers = await many(30, () => send(from(`203.0.113.${(visitor += 1)}`)));
  assert.deepEqual(answers, { 200: 10, 429: 20 });
  assert.equal(sentEmails.length, 10);

  const midnight = (Math.floor(Date.now() / DAY) + 1) * DAY; // in UTC, the same as Resend
  await assertTooMany(await send(from("198.51.100.1")), NO_MORE_EMAILS, (midnight - Date.now()) / 1000);

  mock.timers.setTime(midnight);
  assert.equal((await send(from("198.51.100.1"))).status, 200);
});

test("a wrong email or an email that must wait does not count for the day", async () => {
  assert.equal((await send(from("203.0.113.1"), "not-an-email")).status, 400);
  assert.equal(await emailsToday(), 0);

  const email = newEmail();
  assert.equal((await send(from("203.0.113.1"), email)).status, 200);
  const again = await send(from("203.0.113.1"), email);
  assert.equal((await again.json()).error.code, "TOO_MANY_CODES"); // the limit of loginCodes.js
  assert.equal(await emailsToday(), 1);
});

test("an email that failed counts, because we did try to send it", async () => {
  sendCodeEmail.mock.mockImplementationOnce(async () => {
    throw new Error("Resend answered with status 500");
  });
  const log = mock.method(console, "error", () => {});
  assert.equal((await send(from("203.0.113.1"))).status, 502);
  log.mock.restore();
  assert.equal(await emailsToday(), 1);
});

test("over the daily limit, the last code still works", async () => {
  const email = newEmail();
  await send(from("203.0.113.1"), email);
  const { code } = sentEmails[0];
  await RateLimit.updateMany({ key: /^emails/ }, { count: 90 });
  await LoginCode.updateOne({ email }, { sentAt: new Date(0) }); // the 60 seconds are over
  await assertTooMany(await send(from("203.0.113.1"), email), NO_MORE_EMAILS, 1800 + hoursLeft());

  const res = await ask("/auth/code/verify", {
    method: "POST",
    body: { email, code },
    headers: from("203.0.113.1"),
  });
  assert.equal(res.status, 200);
});

// Seconds from the next full hour until midnight UTC. The clock stands at half past.
const hoursLeft = () => (23 - new Date().getUTCHours()) * 3600;

// ---------- Who is the visitor? ----------

test("two requests that make the same first document both work", async () => {
  for (let i = 1; i <= 20; i += 1) {
    const ip = `198.51.100.${i}`;
    assert.deepEqual(await many(2, () => openLink(from(ip))), { 404: 2 });
    assert.equal((await RateLimit.findOne({ key: new RegExp(visitorHash(ip)) })).count, 2);
  }
});

test("the first document exists already: MongoDB's error is handled", async () => {
  const real = RateLimit.findOneAndUpdate;
  let calls = 0;
  const fake = mock.method(RateLimit, "findOneAndUpdate", function (...args) {
    calls += 1;
    if (calls === 1) throw Object.assign(new Error("duplicate key"), { code: 11000 });
    return real.apply(this, args);
  });
  assert.equal((await openLink(from("203.0.113.1"))).status, 404);
  fake.mock.restore();
  assert.equal(calls, 2);
});

test("without the right secret, nobody can choose their own address", async () => {
  // Every request says it is somebody else. All of them count for the real connection.
  let visitor = 0;
  const liars = await many(25, () => {
    const ip = `203.0.113.${(visitor += 1)}`;
    return send({ "x-visitor-ip": ip, "x-forwarded-for": ip, "x-proxy-secret": "wrong" });
  });
  assert.deepEqual(liars, { 200: 20, 429: 5 });
});

test("with the secret, x-forwarded-for changes nothing", async () => {
  let visitor = 0;
  const answers = await many(25, () =>
    send({ ...from("203.0.113.1"), "x-forwarded-for": `198.51.100.${(visitor += 1)}` }),
  );
  assert.deepEqual(answers, { 200: 20, 429: 5 });
});

test("IPv6: the first 64 bits are one person", async () => {
  let device = 0;
  const answers = await many(25, () => send(from(`2001:db8:1:2::${(device += 1).toString(16)}`)));
  assert.deepEqual(answers, { 200: 20, 429: 5 });
  assert.equal((await send(from("2001:db8:1:3::1"))).status, 200);
});

test("the same address in another spelling has the same hash", () => {
  const same = (a, b) => assert.equal(visitorHash(a), visitorHash(b), `${a} and ${b}`);
  const other = (a, b) => assert.notEqual(visitorHash(a), visitorHash(b), `${a} and ${b}`);
  same("2001:DB8:0:0:1::5", "2001:db8::ffff:1:2:3");
  same("2001:0db8:0001:0002:0003:0004:0005:0006", "2001:db8:1:2::");
  same("::1", "0:0:0:0:9:9:9:9");
  same("fe80::1%eth0", "fe80::2");
  same("::ffff:203.0.113.7", "203.0.113.7");
  other("203.0.113.7", "203.0.113.8");
  other("2001:db8:1:2::1", "2001:db8:1:3::1");
  other("2001:db8::1", "2001:db8:0:1::1");
});

test("the database never contains the address", async () => {
  await openLink(from("203.0.113.77"));
  await openLink(from("2001:db8:aaaa:bbbb::1"));
  const saved = await RateLimit.find().lean();
  assert.equal(saved.length, 2);
  assert.ok(!/203\.0|2001|aaaa/.test(saved.map(({ key }) => key).join()));
  for (const { deleteAt } of saved) assert.equal(deleteAt - Date.now(), HOUR / 2); // the hour ends

  const indexes = await RateLimit.collection.indexes();
  assert.equal(indexes.find(({ key }) => key.deleteAt).expireAfterSeconds, 0);
});

// ---------- The live site ----------

test("production: only requests with the right secret can use the API", async () => {
  process.env.NODE_ENV = "production";
  assert.equal((await openLink(from("203.0.113.1"))).status, 404); // it came through

  for (const secret of ["wrong", "", SECRET.slice(1), `${SECRET}x`, "x".repeat(SECRET.length)]) {
    const res = await openLink({ "x-visitor-ip": "203.0.113.1", "x-proxy-secret": secret });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "NOT_FROM_WEBSITE");
  }
  assert.equal((await openLink({})).status, 403); // no header at all
  assert.equal((await send({})).status, 403);
  assert.equal(sentEmails.length, 0);
});

test("production without PROXY_SECRET: nobody gets in, also not with an empty secret", async () => {
  process.env.NODE_ENV = "production";
  delete process.env.PROXY_SECRET;
  assert.equal((await openLink({})).status, 403);
  assert.equal((await openLink({ "x-proxy-secret": "" })).status, 403);
  assert.equal((await openLink({ "x-proxy-secret": "undefined" })).status, 403);
});

test("production: only GET /api/health is open", async () => {
  process.env.NODE_ENV = "production";
  const res = await ask("/health");
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, "ok");
  assert.equal((await ask("/health", { method: "POST" })).status, 403);
  assert.equal((await ask("/health/more")).status, 403);
  assert.equal((await ask("/auth/me")).status, 403);
});

test("on my own computer everything works without a secret", async () => {
  delete process.env.PROXY_SECRET;
  assert.equal((await openLink({})).status, 404);
  assert.equal((await send({})).status, 200);
});

// Start the real server.js in its own process. It has no database, so it always stops.
// We only look at the reason.
function startError(settings) {
  const options = {
    cwd: path.join(__dirname, ".."),
    env: {
      SystemRoot: process.env.SystemRoot, // Windows needs this to start a program
      MONGODB_URI: "no-database",
      WEB_URL,
      CODE_SECRET: "x",
      RESEND_API_KEY: "x",
      EMAIL_FROM: "x",
      GOOGLE_CLIENT_ID: "x",
      GOOGLE_CLIENT_SECRET: "x",
      ...settings,
    },
  };
  return new Promise((resolve) => {
    execFile(process.execPath, ["src/server.js"], options, (error, stdout, stderr) =>
      resolve(`${error?.code}: ${stderr}`), // "1: Server did not start: ..."
    );
  });
}

test("the live server does not start without a good PROXY_SECRET", async () => {
  const NODE_ENV = "production";
  const [missing, short, good, myComputer] = await Promise.all([
    startError({ NODE_ENV }),
    startError({ NODE_ENV, PROXY_SECRET: "x".repeat(31) }),
    startError({ NODE_ENV, PROXY_SECRET: "x".repeat(32) }),
    startError({}),
  ]);
  assert.match(missing, /^1: .*PROXY_SECRET is missing/);
  assert.match(short, /^1: .*PROXY_SECRET is too short/);
  // These two come further, to the database.
  assert.match(good, /^1: .*Invalid scheme/);
  assert.match(myComputer, /^1: .*Invalid scheme/);
});
