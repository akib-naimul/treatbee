const { test } = require("node:test");
const assert = require("node:assert/strict");
const { startTestServer, signInTestUser, WEB_URL } = require("../testHelpers/startTestServer");
const Group = require("../src/models/Group");
const Member = require("../src/models/Member");
const Activity = require("../src/models/Activity");
const RateLimit = require("../src/models/RateLimit");
const User = require("../src/models/User");

const testServer = startTestServer();

// ---------- Small helpers ----------

// Send one request. Gives back the status and the JSON answer.
async function call(method, path, { cookie, body, headers = { Origin: WEB_URL } } = {}) {
  const res = await fetch(`${testServer.address}/api${path}`, {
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

const look = (token, cookie) => call("GET", `/join/${token}`, { cookie });
const join = (token, cookie, body) => call("POST", `/join/${token}`, { cookie, body });
const readGroup = (cookie, id) => call("GET", `/groups/${id}`, { cookie });
const getLink = (cookie, id) => call("GET", `/groups/${id}/link`, { cookie });
const resetLink = (cookie, id) => call("POST", `/groups/${id}/link/reset`, { cookie });
const disconnect = (cookie, id, memberId) =>
  call("POST", `/groups/${id}/members/${memberId}/disconnect`, { cookie });

// A new group from a new owner, with the names Rafi and Sadia.
async function makeGroup(people = ["Rafi", "Sadia"]) {
  const { cookie } = await signInTestUser();
  const body = { name: "Cox's Bazar", myName: "Nusrat", people };
  const made = await call("POST", "/groups", { cookie, body });
  assert.equal(made.status, 201, made.text);

  const id = made.data.group.id;
  const [ownerId, ...memberIds] = made.data.members.map((member) => member.id);
  const { token } = (await getLink(cookie, id)).data;
  return { id, cookie, token, ownerId, memberIds };
}

// A new user who joins with this body. Gives back the user, the cookie and the member id.
async function joinAsNewUser(token, body) {
  const friend = await signInTestUser();
  const res = await join(token, friend.cookie, body);
  assert.equal(res.status, 200, res.text);
  return { ...friend, memberId: res.data.memberId };
}

function assertError(res, status, code, message) {
  assert.equal(res.status, status, res.text);
  assert.equal(res.data.error.code, code);
  assert.ok(res.data.error.message);
  if (message) assert.equal(res.data.error.message, message);
}

// Everything that can change in one group. Compare it before and after.
async function snapshot(groupId) {
  const group = await Group.findById(groupId);
  const members = await Member.find({ groupId }).sort({ _id: 1 });
  return {
    version: group.version,
    token: group.inviteToken,
    members: members.map(({ name, userId, status }) => `${name} ${userId} ${status}`),
    activities: await Activity.countDocuments({ groupId }),
  };
}

const findActivities = (groupId, type) => Activity.find({ groupId, type });

// The next Activity we save fails. It is the last step of every transaction.
function breakActivity(t) {
  t.mock.method(console, "error", () => {}); // keep the test output clean
  t.mock.method(Activity, "create").mock.mockImplementationOnce(async () => {
    throw new Error("the database stopped");
  });
}

const LINK_MESSAGE = "This link does not work any more. Ask your friend for a new one.";
const TAKEN_MESSAGE = "Someone just took this name. Please pick again.";

// ---------- Looking and joining ----------

test("full flow: look signed out, sign in, take Rafi, see the group", async () => {
  const group = await makeGroup();
  const [rafiId, sadiaId] = group.memberIds;

  const looked = await look(group.token);
  assert.equal(looked.status, 200);
  assert.equal(looked.cache, "no-store");
  assert.deepEqual(looked.data, {
    group: { name: "Cox's Bazar", status: "active" },
    startedBy: "Nusrat",
    people: [
      { id: group.ownerId, name: "Nusrat", joined: true },
      { id: rafiId, name: "Rafi", joined: false },
      { id: sadiaId, name: "Sadia", joined: false },
    ],
    myGroupId: null,
    leftAs: null,
  });

  // Signed in, but not in the group yet.
  const { user, cookie } = await signInTestUser();
  assert.equal((await look(group.token, cookie)).data.myGroupId, null);
  assertError(await readGroup(cookie, group.id), 404, "GROUP_NOT_FOUND");

  const joined = await join(group.token, cookie, { memberId: rafiId });
  assert.equal(joined.status, 200, joined.text);
  assert.equal(joined.cache, "no-store");
  assert.deepEqual(joined.data, { groupId: group.id, memberId: rafiId });

  const read = await readGroup(cookie, group.id);
  assert.equal(read.data.myMemberId, rafiId);
  assert.deepEqual(read.data.members[1], { id: rafiId, name: "Rafi", joined: true });
  assert.equal(read.data.group.version, 2);
  assert.equal((await look(group.token, cookie)).data.myGroupId, group.id);

  // Check what is saved, too.
  assert.ok((await Member.findById(rafiId)).userId.equals(user._id));
  const [activity, ...more] = await findActivities(group.id, "member_joined");
  assert.equal(more.length, 0);
  assert.equal(String(activity.actorMemberId), rafiId);
  assert.equal(String(activity.targetId), rafiId);
  assert.deepEqual(activity.after, { name: "Rafi" });
});

test("join with a new name", async () => {
  const group = await makeGroup();
  const friend = await joinAsNewUser(group.token, { name: "  Tanvir   Ahmed " });

  const { data } = await readGroup(friend.cookie, group.id);
  assert.equal(data.group.version, 2);
  assert.equal(data.members.length, 4);
  assert.deepEqual(data.members[3], { id: friend.memberId, name: "Tanvir Ahmed", joined: true });
  const activities = await findActivities(group.id, "member_joined");
  assert.deepEqual(activities.map((activity) => activity.after), [{ name: "Tanvir Ahmed" }]);
});

test("a new name that is on the list, also with other capitals: NAME_TAKEN", async () => {
  const group = await makeGroup();
  const { cookie } = await signInTestUser();
  const before = await snapshot(group.id);

  const message = "rafi is already on the list. If that is you, go back and pick it.";
  assertError(await join(group.token, cookie, { name: "rafi" }), 409, "NAME_TAKEN", message);
  assert.deepEqual(await snapshot(group.id), before);
});

test("a user name from the email becomes the member's name, a chosen name stays", async () => {
  const group = await makeGroup();
  const emailUser = await signInTestUser({ name: "rafi99", email: "rafi99@example.com" });
  const namedUser = await signInTestUser({ name: "Sadia Islam" });
  await join(group.token, emailUser.cookie, { memberId: group.memberIds[0] });
  await join(group.token, namedUser.cookie, { memberId: group.memberIds[1] });

  assert.equal((await User.findById(emailUser.user._id)).name, "Rafi");
  assert.equal((await User.findById(namedUser.user._id)).name, "Sadia Islam");
});

test("visitors never see the group id, userId, email or token", async () => {
  const group = await makeGroup();
  const friend = await joinAsNewUser(group.token, { memberId: group.memberIds[0] });
  const stranger = await signInTestUser();
  const owner = await Member.findById(group.ownerId);

  for (const cookie of [undefined, stranger.cookie, "treatbee_session=wrong"]) {
    const res = await look(group.token, cookie);
    assert.equal(res.status, 200);
    assert.equal(res.data.myGroupId, null);
    const secrets = [group.id, group.token, owner.userId, friend.user._id, friend.user.email];
    for (const secret of secrets) assert.ok(!res.text.includes(String(secret)));
    assert.doesNotMatch(res.text, /userId|email|token/i);
  }
});

test("only active members are in the list", async () => {
  const group = await makeGroup();
  await Member.updateOne({ _id: group.memberIds[0] }, { status: "left" });
  const { people } = (await look(group.token)).data;
  assert.deepEqual(people.map((person) => person.name), ["Nusrat", "Sadia"]);
});

test("a wrong link: LINK_NOT_FOUND for looking and joining", async () => {
  const { cookie } = await signInTestUser();
  for (const token of ["wrong", "A".repeat(43)]) {
    const looked = await look(token);
    assertError(looked, 404, "LINK_NOT_FOUND", LINK_MESSAGE);
    assert.equal(looked.cache, "no-store");
    assertError(await join(token, cookie, { name: "Tanvir" }), 404, "LINK_NOT_FOUND", LINK_MESSAGE);
  }
});

// ---------- At the same time ----------

test("20 users take the same name at the same time: exactly one wins, 5 times", async () => {
  const users = await Promise.all(Array.from({ length: 20 }, () => signInTestUser()));

  for (let round = 1; round <= 5; round += 1) {
    await RateLimit.deleteMany(); // all rounds come from one address, and that has a limit
    const group = await makeGroup();
    const [rafiId] = group.memberIds;
    const results = await Promise.all(
      users.map(({ cookie }) => join(group.token, cookie, { memberId: rafiId })),
    );

    const winners = users.filter((_, index) => results[index].status === 200);
    assert.equal(winners.length, 1);
    for (const res of results.filter((result) => result.status !== 200)) {
      assertError(res, 409, "NAME_JUST_TAKEN", TAKEN_MESSAGE);
    }
    // The name belongs to the user who got the good answer, and it was saved once.
    assert.ok((await Member.findById(rafiId)).userId.equals(winners[0].user._id));
    const after = await snapshot(group.id);
    assert.equal(after.version, 2);
    assert.equal(after.activities, 2); // group_created and member_joined
  }
});

// Ten requests from one user. `makeBody` gives the body of each one.
async function sendTen(makeBody) {
  const group = await makeGroup();
  const { user, cookie } = await signInTestUser();
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, index) => join(group.token, cookie, makeBody(group, index))),
  );

  const mine = await Member.find({ groupId: group.id, userId: user._id });
  assert.equal(mine.length, 1);
  for (const res of results) {
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.data, { groupId: group.id, memberId: mine[0].id });
  }
  assert.equal((await Group.findById(group.id)).version, 2);
  assert.equal((await findActivities(group.id, "member_joined")).length, 1);
}

test("the same user sends 10 requests for the same name: one membership", async () => {
  await sendTen((group) => ({ memberId: group.memberIds[0] }));
  await sendTen(() => ({ name: "Tanvir" }));
});

test("the same user sends 10 requests for different names: one membership", async () => {
  // Rafi, Sadia, and eight new names.
  await sendTen((group, index) =>
    index < 2 ? { memberId: group.memberIds[index] } : { name: `Friend ${index}` },
  );
});

test("error 11000 for my user: answer with the membership that was saved", async (t) => {
  const group = await makeGroup();
  const friend = await joinAsNewUser(group.token, { memberId: group.memberIds[0] });
  const before = await snapshot(group.id);

  // The first check does not see my membership, so only the unique index can stop us.
  const findOne = t.mock.method(Member, "findOne");
  for (const body of [{ memberId: group.memberIds[1] }, { name: "Tanvir" }]) {
    findOne.mock.mockImplementationOnce(() => ({ session: async () => null }), findOne.mock.callCount());
    const res = await join(group.token, friend.cookie, body);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.memberId, friend.memberId);
    assert.deepEqual(await snapshot(group.id), before);
  }
});

test("49 people, then 5 new people at the same time: only one gets in", async () => {
  const group = await makeGroup(Array.from({ length: 48 }, (_, index) => `Friend ${index}`));
  const users = await Promise.all(Array.from({ length: 5 }, () => signInTestUser()));
  const results = await Promise.all(
    users.map(({ cookie }, index) => join(group.token, cookie, { name: `New ${index}` })),
  );

  assert.equal(results.filter((res) => res.status === 200).length, 1);
  for (const res of results.filter((result) => result.status !== 200)) {
    assertError(res, 409, "GROUP_FULL");
  }
  assert.equal(await Member.countDocuments({ groupId: group.id }), 50);

  // A full group still has free names on the list.
  await joinAsNewUser(group.token, { memberId: group.memberIds[0] });
});

// ---------- Already in the group, and bad requests ----------

test("already a member: nothing changes, also when I ask for another name", async () => {
  const group = await makeGroup();
  const [rafiId, sadiaId] = group.memberIds;
  const friend = await joinAsNewUser(group.token, { memberId: rafiId });
  const before = await snapshot(group.id);

  for (const body of [{ memberId: rafiId }, { memberId: sadiaId }, { name: "Tanvir" }]) {
    const res = await join(group.token, friend.cookie, body);
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.data, { groupId: group.id, memberId: rafiId });
  }
  assert.deepEqual(await snapshot(group.id), before);
});

test("a name that I cannot take: NAME_JUST_TAKEN and nothing changes", async () => {
  const group = await makeGroup();
  const otherGroup = await makeGroup();
  const [rafiId, sadiaId] = group.memberIds;
  await joinAsNewUser(group.token, { memberId: rafiId });
  await Member.updateOne({ _id: sadiaId }, { status: "left" });
  const { cookie } = await signInTestUser();
  const before = await snapshot(group.id);
  const otherBefore = await snapshot(otherGroup.id);

  // Already taken, left the group, in another group.
  for (const memberId of [rafiId, sadiaId, otherGroup.memberIds[0]]) {
    const res = await join(group.token, cookie, { memberId });
    assertError(res, 409, "NAME_JUST_TAKEN", TAKEN_MESSAGE);
  }
  assert.deepEqual(await snapshot(group.id), before);
  assert.deepEqual(await snapshot(otherGroup.id), otherBefore);
});

test("bad input: INVALID_INPUT and nothing changes", async () => {
  const group = await makeGroup();
  const { cookie } = await signInTestUser();
  const before = await snapshot(group.id);

  const badBodies = [
    undefined,
    {},
    [],
    { memberId: group.memberIds[0], name: "Tanvir" },
    { memberId: "abc" },
    { memberId: { $gt: "" } },
    { memberId: null },
    { memberId: [group.memberIds[0]] },
    { name: { $gt: "" } },
    { name: "   " },
    { name: "x".repeat(41) },
  ];
  for (const body of badBodies) {
    assertError(await join(group.token, cookie, body), 400, "INVALID_INPUT");
  }
  assert.deepEqual(await snapshot(group.id), before);
});

test("signed out gives 401 for joining, a wrong Origin gives 403", async () => {
  const group = await makeGroup();
  const { cookie } = await signInTestUser();
  const body = { memberId: group.memberIds[0] };
  const before = await snapshot(group.id);

  const signedOut = await join(group.token, undefined, body);
  assertError(signedOut, 401, "NOT_SIGNED_IN");
  assert.equal(signedOut.cache, "no-store");

  const paths = [
    `/join/${group.token}`,
    `/groups/${group.id}/link/reset`,
    `/groups/${group.id}/members/${group.memberIds[0]}/disconnect`,
  ];
  for (const path of paths) {
    const headers = { Origin: "https://evil.example" };
    assertError(await call("POST", path, { cookie, body, headers }), 403, "BAD_ORIGIN");
  }
  assert.deepEqual(await snapshot(group.id), before);
});

test("a closed group: looking works, joining does not", async () => {
  const group = await makeGroup();
  const friend = await joinAsNewUser(group.token, { memberId: group.memberIds[0] });
  await Group.updateOne({ _id: group.id }, { status: "closed" });
  const { cookie } = await signInTestUser();
  const before = await snapshot(group.id);

  const looked = await look(group.token);
  assert.equal(looked.status, 200);
  assert.equal(looked.data.group.status, "closed");
  for (const body of [{ memberId: group.memberIds[1] }, { name: "Tanvir" }]) {
    assertError(await join(group.token, cookie, body), 409, "GROUP_CLOSED");
  }

  // A person who is already in the group still gets the normal answer.
  const again = await join(group.token, friend.cookie, { memberId: group.memberIds[0] });
  assert.equal(again.status, 200);
  assert.deepEqual(await snapshot(group.id), before);
});

// ---------- The link ----------

test("every member gets the link, and only the owner can reset it", async () => {
  const group = await makeGroup();
  const friend = await joinAsNewUser(group.token, { memberId: group.memberIds[0] });
  const before = await snapshot(group.id);

  const link = await getLink(friend.cookie, group.id);
  assert.equal(link.status, 200);
  assert.equal(link.cache, "no-store");
  assert.deepEqual(link.data, { token: group.token });

  assertError(await resetLink(friend.cookie, group.id), 403, "OWNER_ONLY");
  assert.deepEqual(await snapshot(group.id), before);
});

test("after a reset: the old link stops, the new one works, and members stay", async () => {
  const group = await makeGroup();
  const friend = await joinAsNewUser(group.token, { memberId: group.memberIds[0] });

  const reset = await resetLink(group.cookie, group.id);
  assert.equal(reset.status, 200, reset.text);
  const { token } = reset.data;
  assert.deepEqual(reset.data, { token });
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(token, group.token);
  assert.equal((await getLink(friend.cookie, group.id)).data.token, token);

  const { cookie } = await signInTestUser();
  const body = { memberId: group.memberIds[1] };
  assertError(await look(group.token), 404, "LINK_NOT_FOUND", LINK_MESSAGE);
  assertError(await join(group.token, cookie, body), 404, "LINK_NOT_FOUND", LINK_MESSAGE);

  const read = await readGroup(friend.cookie, group.id); // still inside
  assert.equal(read.status, 200);
  assert.equal(read.data.group.version, 3); // joined, reset
  assert.equal((await look(token)).status, 200);
  assert.equal((await join(token, cookie, body)).status, 200);

  // One line in the history, and no token in any of them.
  assert.equal((await findActivities(group.id, "link_reset")).length, 1);
  const history = JSON.stringify(await Activity.find({ groupId: group.id }));
  assert.ok(!history.includes(token));
  assert.ok(!history.includes(group.token));
});

test("a stranger gets GROUP_NOT_FOUND on link, reset and disconnect", async () => {
  const group = await makeGroup();
  const { cookie } = await signInTestUser();
  const before = await snapshot(group.id);

  assertError(await getLink(cookie, group.id), 404, "GROUP_NOT_FOUND");
  assertError(await resetLink(cookie, group.id), 404, "GROUP_NOT_FOUND");
  assertError(await disconnect(cookie, group.id, group.memberIds[0]), 404, "GROUP_NOT_FOUND");
  assert.deepEqual(await snapshot(group.id), before);
});

// ---------- Disconnect ----------

test("That's not me: the name stays, I lose access, another user can take it", async () => {
  const group = await makeGroup();
  const [rafiId] = group.memberIds;
  const friend = await joinAsNewUser(group.token, { memberId: rafiId });

  const res = await disconnect(friend.cookie, group.id, rafiId);
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(res.data, { member: { id: rafiId, name: "Rafi", joined: false } });
  assertError(await readGroup(friend.cookie, group.id), 404, "GROUP_NOT_FOUND");

  const read = await readGroup(group.cookie, group.id);
  assert.deepEqual(read.data.members[1], { id: rafiId, name: "Rafi", joined: false });
  assert.equal(read.data.group.version, 3); // joined, disconnected
  const [activity] = await findActivities(group.id, "member_disconnected");
  assert.equal(String(activity.actorMemberId), rafiId);
  assert.equal(String(activity.targetId), rafiId);

  await joinAsNewUser(group.token, { memberId: rafiId });
  // And I can come back with the right name.
  const again = await join(group.token, friend.cookie, { memberId: group.memberIds[1] });
  assert.equal(again.status, 200, again.text);
});

test("the owner disconnects someone, a member cannot disconnect another member", async () => {
  const group = await makeGroup();
  const [rafiId, sadiaId] = group.memberIds;
  const rafi = await joinAsNewUser(group.token, { memberId: rafiId });
  await joinAsNewUser(group.token, { memberId: sadiaId });
  const before = await snapshot(group.id);

  for (const memberId of [sadiaId, group.ownerId]) {
    assertError(await disconnect(rafi.cookie, group.id, memberId), 403, "NOT_ALLOWED");
  }
  assert.deepEqual(await snapshot(group.id), before);

  assert.equal((await disconnect(group.cookie, group.id, rafiId)).status, 200);
  assertError(await readGroup(rafi.cookie, group.id), 404, "GROUP_NOT_FOUND");
  const [activity] = await findActivities(group.id, "member_disconnected");
  assert.equal(String(activity.actorMemberId), group.ownerId);
});

test("people who cannot be disconnected", async () => {
  const group = await makeGroup();
  const otherGroup = await makeGroup();
  const [rafiId, sadiaId] = group.memberIds;
  await Member.updateOne({ _id: sadiaId }, { status: "left" });
  const before = await snapshot(group.id);

  const message = "The person who takes care of the group cannot be disconnected.";
  const tryIt = (memberId) => disconnect(group.cookie, group.id, memberId);
  assertError(await tryIt(group.ownerId), 409, "OWNER_MUST_STAY", message);
  assertError(await tryIt(rafiId), 409, "NOT_JOINED");
  for (const memberId of [sadiaId, otherGroup.memberIds[0], otherGroup.ownerId, "abc"]) {
    assertError(await tryIt(memberId), 404, "MEMBER_NOT_FOUND");
  }
  assert.deepEqual(await snapshot(group.id), before);
});

// ---------- When saving fails ----------

test("saving fails in the middle: nothing changes", async (t) => {
  const group = await makeGroup();
  const [rafiId, sadiaId] = group.memberIds;
  await joinAsNewUser(group.token, { memberId: rafiId });
  const { user, cookie } = await signInTestUser({ name: "tanvir5", email: "tanvir5@example.com" });
  const before = await snapshot(group.id);

  const actions = [
    () => join(group.token, cookie, { memberId: sadiaId }),
    () => join(group.token, cookie, { name: "Tanvir" }),
    () => resetLink(group.cookie, group.id),
    () => disconnect(group.cookie, group.id, rafiId),
  ];
  for (const action of actions) {
    breakActivity(t);
    assertError(await action(), 500, "SERVER_ERROR");
    t.mock.restoreAll();
    assert.deepEqual(await snapshot(group.id), before);
  }
  assert.equal((await User.findById(user._id)).name, "tanvir5");
});
