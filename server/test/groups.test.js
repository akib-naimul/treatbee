const { test } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { startTestServer, signInTestUser, WEB_URL } = require("../testHelpers/startTestServer");
const Group = require("../src/models/Group");
const Member = require("../src/models/Member");
const Activity = require("../src/models/Activity");
const User = require("../src/models/User");

const testServer = startTestServer();

// ---------- Small helpers ----------

// Send one request. Gives back the status and the JSON answer.
async function call(method, path, { cookie, body, headers = { Origin: WEB_URL } } = {}) {
  const res = await fetch(`${testServer.address}/api/groups${path}`, {
    method,
    headers: {
      ...headers,
      ...(cookie && { Cookie: cookie }),
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, cache: res.headers.get("cache-control"), text, data: JSON.parse(text) };
}

const trip = { name: "Cox's Bazar", myName: "Nusrat", people: ["Rafi", "Sadia"] };

// Make a group. Gives back its id and the answer.
async function makeGroup(cookie, changes = {}) {
  const res = await call("POST", "", { cookie, body: { ...trip, ...changes } });
  assert.equal(res.status, 201, res.text);
  return { id: res.data.group.id, ...res };
}

const readGroup = (cookie, id) => call("GET", `/${id}`, { cookie });
const addName = (cookie, id, name) => call("POST", `/${id}/members`, { cookie, body: { name } });

function assertError(res, status, code) {
  assert.equal(res.status, status, res.text);
  assert.equal(res.data.error.code, code);
  assert.ok(res.data.error.message);
}

// Everything that can change in one group. Compare it before and after.
async function snapshot(groupId) {
  return {
    version: (await Group.findById(groupId)).version,
    members: await Member.countDocuments({ groupId }),
    activities: await Activity.countDocuments({ groupId }),
  };
}

// The next Activity we save fails. It is the last step of both transactions.
function breakActivity(t) {
  t.mock.method(console, "error", () => {}); // keep the test output clean
  t.mock.method(Activity, "create").mock.mockImplementationOnce(async () => {
    throw new Error("the database stopped");
  });
}

// ---------- Making and reading ----------

// The answer of GET /groups for a user without groups.
const NO_GROUPS = { youGet: 0, youOwe: 0, lastNewsAt: null, groups: [] };

test("make a group and read it back", async () => {
  const { user, cookie } = await signInTestUser();
  const made = await makeGroup(cookie, { name: "  Cox's   Bazar ", people: [" Rafi ", "Sadia"] });
  const { group, myMemberId, members } = made.data;

  assert.deepEqual(group, {
    id: group.id,
    name: "Cox's Bazar", // the extra spaces are gone
    status: "active",
    version: 1,
    ownerMemberId: myMemberId, // I am the owner
  });
  assert.deepEqual(members, [
    { id: myMemberId, name: "Nusrat", joined: true },
    { id: members[1].id, name: "Rafi", joined: false },
    { id: members[2].id, name: "Sadia", joined: false },
  ]);

  const read = await readGroup(cookie, group.id);
  assert.equal(read.status, 200);
  assert.deepEqual(read.data, made.data);

  // Check what is saved, too.
  const saved = await Group.findById(group.id);
  assert.equal(saved.currency, "BDT");
  assert.equal(saved.linkViewAllowed, true);
  assert.equal(Buffer.from(saved.inviteToken, "base64url").length, 32);
  assert.ok((await Member.findById(myMemberId)).userId.equals(user._id));
  const activities = await Activity.find({ groupId: group.id });
  assert.equal(activities.length, 1);
  assert.equal(activities[0].type, "group_created");
  assert.equal(String(activities[0].actorMemberId), myMemberId);
});

test("the list shows my groups, newest change first", async () => {
  const { cookie } = await signInTestUser();
  const first = await makeGroup(cookie, { name: "First" });
  const second = await makeGroup(cookie, { name: "Second", people: [] });

  const newest = await call("GET", "", { cookie });
  assert.deepEqual(newest.data.groups.map((group) => group.name), ["Second", "First"]);

  await addName(cookie, first.id, "Tanvir"); // now First has the newest change

  const res = await call("GET", "", { cookie });
  assert.equal(res.status, 200);
  const noBills = { status: "active", myBalance: 0, toConfirm: 0, lastBillAt: null };
  assert.deepEqual(res.data, {
    youGet: 0,
    youOwe: 0,
    lastNewsAt: null, // I did everything myself
    groups: [
      { id: first.id, name: "First", memberCount: 4, ...noBills },
      { id: second.id, name: "Second", memberCount: 1, ...noBills },
    ],
  });
});

test("the answers never contain userId, email or inviteToken", async () => {
  const { user, cookie } = await signInTestUser();
  const made = await makeGroup(cookie);
  const { inviteToken } = await Group.findById(made.id);
  const answers = [
    made,
    await readGroup(cookie, made.id),
    await call("GET", "", { cookie }),
    await addName(cookie, made.id, "Tanvir"),
  ];
  for (const { text, cache } of answers) {
    for (const secret of ["userId", "email", "inviteToken", user.id, user.email, inviteToken]) {
      assert.ok(!text.includes(secret), `${secret} is in ${text}`);
    }
    assert.equal(cache, "no-store");
  }
});

test("names in Bangla and with emoji work", async () => {
  const { cookie } = await signInTestUser();
  const { id, data } = await makeGroup(cookie, {
    name: "কক্সবাজার ট্যুর 🏖️",
    myName: "নুসরাত",
    people: ["রাফি 🎉", "রাফি 🐝"], // a different emoji is a different name
  });
  assert.equal(data.group.name, "কক্সবাজার ট্যুর 🏖️");
  assert.deepEqual(data.members.map((member) => member.name), ["নুসরাত", "রাফি 🎉", "রাফি 🐝"]);

  assert.equal((await addName(cookie, id, "সাদিয়া")).status, 201);
  assertError(await addName(cookie, id, "নুসরাত"), 409, "NAME_TAKEN");
});

// ---------- Who can see a group ----------

test("signed out gives 401 on every route", async () => {
  const { cookie } = await signInTestUser();
  const { id } = await makeGroup(cookie);
  const answers = [
    await call("GET", ""),
    await call("POST", "", { body: trip }),
    await readGroup(undefined, id),
    await addName(undefined, id, "Tanvir"),
  ];
  for (const res of answers) assertError(res, 401, "NOT_SIGNED_IN");
});

test("a wrong Origin or no Origin gives 403", async () => {
  const { cookie } = await signInTestUser();
  const { id } = await makeGroup(cookie);
  const before = await snapshot(id);
  for (const headers of [{}, { Origin: "https://evil.example" }]) {
    assertError(await call("POST", "", { cookie, body: trip, headers }), 403, "BAD_ORIGIN");
    const body = { name: "Tanvir" };
    const res = await call("POST", `/${id}/members`, { cookie, body, headers });
    assertError(res, 403, "BAD_ORIGIN");
  }
  assert.deepEqual(await snapshot(id), before);
});

test("another user gets the same 404 as for a group that does not exist", async () => {
  const owner = await signInTestUser();
  const stranger = await signInTestUser();
  const { id } = await makeGroup(owner.cookie);
  const before = await snapshot(id);

  const missingId = String(new mongoose.Types.ObjectId());
  const answers = [];
  for (const groupId of [id, missingId, "abc"]) {
    answers.push(await readGroup(stranger.cookie, groupId));
    answers.push(await addName(stranger.cookie, groupId, "Tanvir"));
  }
  for (const res of answers) {
    assertError(res, 404, "GROUP_NOT_FOUND");
    assert.equal(res.text, answers[0].text); // exactly the same answer
  }

  assert.deepEqual((await call("GET", "", { cookie: stranger.cookie })).data, NO_GROUPS);
  assert.deepEqual(await snapshot(id), before);
});

test("a member who left cannot see the group", async () => {
  const { cookie } = await signInTestUser();
  const { id, data } = await makeGroup(cookie);
  await Member.updateOne({ _id: data.myMemberId }, { status: "left" });

  assertError(await readGroup(cookie, id), 404, "GROUP_NOT_FOUND");
  assertError(await addName(cookie, id, "Tanvir"), 404, "GROUP_NOT_FOUND");
  assert.deepEqual((await call("GET", "", { cookie })).data, NO_GROUPS);
});

// ---------- The same name twice ----------

const sameNames = [
  ["in the list", { people: ["Rafi", "Sadia", "Rafi"] }, "Rafi"],
  ["with other capital letters", { people: ["Rafi", "rAFI"] }, "rAFI"],
  ["the same as myName", { people: ["Sadia", "NUSRAT"] }, "NUSRAT"],
];

for (const [name, changes, taken] of sameNames) {
  test(`the same name twice, ${name}: NAME_TAKEN and no group`, async () => {
    const { cookie } = await signInTestUser();
    const res = await call("POST", "", { cookie, body: { ...trip, ...changes } });
    assertError(res, 409, "NAME_TAKEN");
    assert.equal(
      res.data.error.message,
      `${taken} is already in this group. Try a small change, like ${taken} K.`,
    );
    assert.deepEqual((await call("GET", "", { cookie })).data, NO_GROUPS);
  });
}

test("adding a name that is already there: NAME_TAKEN and nothing changes", async () => {
  const { cookie } = await signInTestUser();
  const { id } = await makeGroup(cookie);
  const before = await snapshot(id);
  for (const name of ["Rafi", "rafi", "  RAFI "]) {
    assertError(await addName(cookie, id, name), 409, "NAME_TAKEN");
  }
  assert.deepEqual(await snapshot(id), before);
});

// ---------- Adding a name ----------

test("adding a name: version goes up by 1 and one activity is saved", async () => {
  const { cookie } = await signInTestUser();
  const { id, data } = await makeGroup(cookie);

  const res = await addName(cookie, id, " Tanvir   Ahmed ");
  assert.equal(res.status, 201);
  const { member } = res.data;
  assert.deepEqual(member, { id: member.id, name: "Tanvir Ahmed", joined: false });

  const read = await readGroup(cookie, id);
  assert.equal(read.data.group.version, 2);
  assert.deepEqual(read.data.members, [...data.members, member]); // the new one is last

  const activities = await Activity.find({ groupId: id, type: "member_added" });
  assert.equal(activities.length, 1);
  assert.equal(String(activities[0].actorMemberId), data.myMemberId);
  assert.equal(String(activities[0].targetId), member.id);
  assert.deepEqual(activities[0].after, { name: "Tanvir Ahmed" });
});

test("if adding a name fails in the middle, nothing changes", async (t) => {
  const { cookie } = await signInTestUser();
  const { id } = await makeGroup(cookie);
  const before = await snapshot(id);
  breakActivity(t);
  assertError(await addName(cookie, id, "Tanvir"), 500, "SERVER_ERROR");
  assert.deepEqual(await snapshot(id), before);
});

test("a closed group: GROUP_CLOSED and nothing changes", async () => {
  const { cookie } = await signInTestUser();
  const { id } = await makeGroup(cookie);
  await Group.updateOne({ _id: id }, { status: "closed" });
  const before = await snapshot(id);

  assertError(await addName(cookie, id, "Tanvir"), 409, "GROUP_CLOSED");
  assert.deepEqual(await snapshot(id), before);
  assert.equal((await readGroup(cookie, id)).data.group.status, "closed"); // we can still read it
});

// ---------- Many requests at the same time ----------

test("10 requests at the same time with the same name add it only once", async () => {
  const { cookie } = await signInTestUser();
  const { id } = await makeGroup(cookie);
  const answers = await Promise.all(
    Array.from({ length: 10 }, () => addName(cookie, id, "Tanvir")),
  );
  assert.equal(answers.filter((res) => res.status === 201).length, 1);
  for (const res of answers.filter((res) => res.status !== 201)) assertError(res, 409, "NAME_TAKEN");
  assert.deepEqual(await snapshot(id), { version: 2, members: 4, activities: 2 });
});

test("49 people, then 5 requests at the same time: only one works", async () => {
  const { cookie } = await signInTestUser();
  const people = Array.from({ length: 48 }, (_, i) => `Friend ${i + 1}`); // and me = 49
  const { id } = await makeGroup(cookie, { people });
  const answers = await Promise.all(
    Array.from({ length: 5 }, (_, i) => addName(cookie, id, `Late friend ${i + 1}`)),
  );
  assert.equal(answers.filter((res) => res.status === 201).length, 1);
  for (const res of answers.filter((res) => res.status !== 201)) assertError(res, 409, "GROUP_FULL");
  assert.deepEqual(await snapshot(id), { version: 2, members: 50, activities: 2 });
});

// ---------- My user name, and a transaction that fails ----------

test("the email user's name changes to myName, but a real name stays", async () => {
  const emailUser = await signInTestUser({ name: "nushu99", email: "nushu99@example.com" });
  await makeGroup(emailUser.cookie);
  assert.equal((await User.findById(emailUser.user._id)).name, "Nusrat");

  const namedUser = await signInTestUser({ name: "Nusrat Jahan" });
  await makeGroup(namedUser.cookie);
  assert.equal((await User.findById(namedUser.user._id)).name, "Nusrat Jahan");
});

test("if making a group fails in the middle, nothing is saved", async (t) => {
  const { user, cookie } = await signInTestUser({ name: "sadia7", email: "sadia7@example.com" });
  const countAll = () =>
    Promise.all([Group.countDocuments(), Member.countDocuments(), Activity.countDocuments()]);
  const before = await countAll();

  breakActivity(t);
  assertError(await call("POST", "", { cookie, body: trip }), 500, "SERVER_ERROR");

  assert.deepEqual(await countAll(), before);
  assert.equal((await User.findById(user._id)).name, "sadia7");
});

// ---------- Bad input ----------

const badGroups = [
  ["an empty group name", { name: "" }, "Please enter a group name."],
  ["a group name with only spaces", { name: "   " }, "Please enter a group name."],
  ["a group name that is too long", { name: "a".repeat(61) }, "The group name can have at most 60 characters."],
  ["an object as group name", { name: { $gt: "" } }, "Please enter a group name."],
  ["an empty myName", { myName: " " }, "Please enter your name."],
  ["a myName that is too long", { myName: "a".repeat(41) }, "Your name can have at most 40 characters."],
  ["an object as myName", { myName: { $gt: "" } }, "Please enter your name."],
  ["people is not a list", { people: "Rafi" }, "Please send the people as a list of names."],
  ["an empty name in people", { people: ["Rafi", " "] }, "Please enter a name for each person."],
  ["an object in people", { people: [{ $gt: "" }] }, "Please enter a name for each person."],
  ["51 people with me", { people: Array.from({ length: 50 }, (_, i) => `F${i}`) }, "A group can have at most 50 people."],
];

for (const [name, changes, message] of badGroups) {
  test(`bad input gives 400: ${name}`, async () => {
    const { cookie } = await signInTestUser();
    const res = await call("POST", "", { cookie, body: { ...trip, ...changes } });
    assertError(res, 400, "INVALID_INPUT");
    assert.equal(res.data.error.message, message);
  });
}

test("bad input gives 400 when adding a name", async () => {
  const { cookie } = await signInTestUser();
  const { id } = await makeGroup(cookie);
  const before = await snapshot(id);
  for (const name of [undefined, "", "   ", "a".repeat(41), { $gt: "" }, ["Rafi"]]) {
    assertError(await addName(cookie, id, name), 400, "INVALID_INPUT");
  }
  assert.deepEqual(await snapshot(id), before);
});
