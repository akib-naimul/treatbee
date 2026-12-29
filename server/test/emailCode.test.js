const { test, mock, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const { startTestServer, WEB_URL } = require("../testHelpers/startTestServer");
const emailService = require("../src/services/email");
const LoginCode = require("../src/models/LoginCode");
const RateLimit = require("../src/models/RateLimit");
const User = require("../src/models/User");

const testServer = startTestServer();

// ---------- Small helpers ----------

// Catch every email here. The real sendCodeEmail never runs in these tests.
let sentEmails = [];
const sendCodeEmail = mock.method(emailService, "sendCodeEmail", async (email, code) => {
  sentEmails.push({ email, code });
});
beforeEach(() => {
  sentEmails = [];
});

// Every test uses its own email, so the limits of one test do not touch another.
let count = 0;
function newEmail() {
  count += 1;
  return `friend${count}@example.com`;
}

function post(path, body, headers = { Origin: WEB_URL }) {
  return fetch(`${testServer.address}/api/auth/code/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

const send = (email) => post("send", { email });
const verify = (email, code) => post("verify", { email, code });

// Ask for a code and read it from the caught email.
async function getCode(email) {
  const res = await send(email);
  assert.equal(res.status, 200);
  return sentEmails.at(-1).code;
}

// Act as if the last code was sent 61 seconds ago.
const passOneMinute = (email) =>
  LoginCode.updateOne({ email }, { sentAt: new Date(Date.now() - 61 * 1000) });

const wrongCode = (code) => (code === "000000" ? "111111" : "000000");

async function assertError(res, status, code) {
  assert.equal(res.status, status);
  const { error } = await res.json();
  assert.equal(error.code, code);
  return error.message;
}

// ---------- Signing in ----------

test("full flow: send, verify, then me shows the user", async () => {
  const email = newEmail();
  const sent = await send(email);
  assert.equal(sent.status, 200);
  assert.deepEqual(await sent.json(), { ok: true });
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].email, email);
  assert.match(sentEmails[0].code, /^\d{6}$/);

  const verified = await verify(email, sentEmails[0].code);
  assert.equal(verified.status, 200);
  const { user } = await verified.json();
  // The name is the part of the email before @.
  assert.deepEqual(user, { id: user.id, name: email.split("@")[0], email, avatarUrl: null });

  // Send the new cookie back, like a browser does.
  const setCookie = verified.headers.get("set-cookie");
  assert.match(setCookie, /HttpOnly/);
  const me = await fetch(`${testServer.address}/api/auth/me`, {
    headers: { Cookie: setCookie.split(";")[0] },
  });
  assert.deepEqual(await me.json(), { user });
});

test("signing in again uses the same user, also with capital letters", async () => {
  const email = newEmail();
  const first = await (await verify(email, await getCode(email))).json();

  await passOneMinute(email);
  // Ask with small letters, then sign in with capital letters.
  const second = await (await verify(email.toUpperCase(), await getCode(email))).json();

  assert.deepEqual(second, first);
  assert.equal(await User.countDocuments({ email }), 1);
});

// ---------- Codes that must not work ----------

test("wrong, expired and used codes all give the same error", async () => {
  const wrongEmail = newEmail();
  const code = await getCode(wrongEmail);
  const wrong = await assertError(await verify(wrongEmail, wrongCode(code)), 400, "INVALID_CODE");

  const expiredEmail = newEmail();
  const expiredCode = await getCode(expiredEmail);
  await LoginCode.updateOne({ email: expiredEmail }, { expiresAt: new Date(Date.now() - 1000) });
  const expired = await assertError(await verify(expiredEmail, expiredCode), 400, "INVALID_CODE");

  const usedEmail = newEmail();
  const usedCode = await getCode(usedEmail);
  assert.equal((await verify(usedEmail, usedCode)).status, 200);
  const used = await assertError(await verify(usedEmail, usedCode), 400, "INVALID_CODE");

  assert.equal(expired, wrong);
  assert.equal(used, wrong);
});

test("after 5 wrong tries, the right code fails too", async () => {
  const email = newEmail();
  const code = await getCode(email);
  for (let i = 0; i < 5; i++) {
    await assertError(await verify(email, wrongCode(code)), 400, "INVALID_CODE");
  }
  await assertError(await verify(email, code), 400, "INVALID_CODE");
});

test("a new code makes the old one stop working", async () => {
  const email = newEmail();
  const oldCode = await getCode(email);
  await passOneMinute(email);
  const newCode = await getCode(email);

  await assertError(await verify(email, oldCode), 400, "INVALID_CODE");
  assert.equal((await verify(email, newCode)).status, 200);
});

// ---------- Many requests at the same time ----------

test("20 verify requests at the same time: the code works only once", async () => {
  for (let round = 1; round <= 10; round++) {
    await RateLimit.deleteMany(); // all rounds come from one address, and that has a limit
    const email = newEmail();
    const code = await getCode(email);
    const answers = await Promise.all(Array.from({ length: 20 }, () => verify(email, code)));
    const worked = answers.filter((res) => res.status === 200);
    assert.equal(worked.length, 1, `round ${round}`);
  }
});

test("20 send requests at the same time: only one email", async () => {
  const email = newEmail();
  const answers = await Promise.all(Array.from({ length: 20 }, () => send(email)));
  assert.equal(answers.filter((res) => res.status === 200).length, 1);
  assert.equal(answers.filter((res) => res.status === 429).length, 19);
  assert.equal(sentEmails.length, 1);
});

// ---------- Limits ----------

test("a second code within 60 seconds gives 429", async () => {
  const email = newEmail();
  await getCode(email);
  await assertError(await send(email), 429, "TOO_MANY_CODES");
  assert.equal(sentEmails.length, 1);
});

test("a 6th code within one hour gives 429", async () => {
  const email = newEmail();
  for (let i = 0; i < 5; i++) {
    await getCode(email);
    await passOneMinute(email);
  }
  await assertError(await send(email), 429, "TOO_MANY_CODES");
  assert.equal(sentEmails.length, 5);
});

test("a code sent 55 minutes after the first one still has its full 10 minutes", async () => {
  const email = newEmail();
  await getCode(email);

  // Move every time back, as if the first code was sent 55 minutes ago.
  const minute = 60 * 1000;
  const first = await LoginCode.findOne({ email });
  const back = (date) => new Date(date.getTime() - 55 * minute);
  await LoginCode.updateOne(
    { email },
    { sentAt: back(first.sentAt), expiresAt: back(first.expiresAt), deleteAt: back(first.deleteAt) },
  );

  await getCode(email);
  const second = await LoginCode.findOne({ email });
  assert.equal(second.expiresAt - second.sentAt, 10 * minute);
  assert.ok(second.deleteAt > second.expiresAt, "MongoDB must not delete the code too early");
});

test("if the email fails: 502, and the user can try again at once", async (t) => {
  t.mock.method(console, "error", () => {}); // keep the test output clean
  const email = newEmail();
  sendCodeEmail.mock.mockImplementationOnce(async () => {
    throw new Error("Resend is down");
  });
  await assertError(await send(email), 502, "EMAIL_FAILED");

  const code = await getCode(email); // no waiting
  assert.equal((await verify(email, code)).status, 200);

  // The failed email still counts for the limit of 5.
  const saved = await LoginCode.findOne({ email });
  assert.equal(saved.sendCount, 2);
});

// ---------- Safety ----------

test("the database never contains the code", async () => {
  const email = newEmail();
  const code = await getCode(email);

  const saved = await LoginCode.findOne({ email });
  const hash = crypto.createHmac("sha256", process.env.CODE_SECRET).update(email + code).digest("hex");
  assert.equal(saved.codeHash, hash);

  // Look for the code in everything we saved. \b means "a whole word", because
  // a long hash can have the same 6 digits inside it by luck.
  const collections = await mongoose.connection.db.collections();
  for (const collection of collections) {
    const text = JSON.stringify(await collection.find().toArray());
    assert.doesNotMatch(text, new RegExp(`\\b${code}\\b`), collection.collectionName);
  }
});

const badInputs = [
  ["send: no email", "send", {}],
  ["send: a wrong email", "send", { email: "not-an-email" }],
  ["send: an object as email", "send", { email: { $gt: "" } }],
  ["verify: no email", "verify", { code: "123456" }],
  ["verify: a wrong email", "verify", { email: "not-an-email", code: "123456" }],
  ["verify: an object as email", "verify", { email: { $gt: "" }, code: "123456" }],
  ["verify: an object as code", "verify", { email: "a@example.com", code: { $gt: "" } }],
  ["verify: a 5-digit code", "verify", { email: "a@example.com", code: "12345" }],
];

for (const [name, path, body] of badInputs) {
  test(`bad input gives 400: ${name}`, async () => {
    await assertError(await post(path, body), 400, "INVALID_INPUT");
    assert.equal(sentEmails.length, 0);
  });
}

test("both routes give 403 without the right Origin", async () => {
  const email = newEmail();
  for (const headers of [{}, { Origin: "https://evil.example" }]) {
    await assertError(await post("send", { email }, headers), 403, "BAD_ORIGIN");
    await assertError(await post("verify", { email, code: "123456" }, headers), 403, "BAD_ORIGIN");
  }
  assert.equal(sentEmails.length, 0);
});
