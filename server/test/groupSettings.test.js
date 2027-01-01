const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { startTestServer, signInTestUser, WEB_URL } = require("../testHelpers/startTestServer");
const Activity = require("../src/models/Activity");
const Expense = require("../src/models/Expense");
const Group = require("../src/models/Group");
const Member = require("../src/models/Member");
const Settlement = require("../src/models/Settlement");

const testServer = startTestServer();

// ---------- Small helpers ----------

const newId = () => crypto.randomUUID();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function call(method, path, { cookie, body, origin = WEB_URL } = {}) {
  const res = await fetch(`${testServer.address}/api${path}`, {
    method,
    headers: {
      Origin: origin,
      ...(cookie && { Cookie: cookie }),
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, text, data: text ? JSON.parse(text) : null };
}

async function must(method, path, cookie, body) {
  const res = await call(method, path, { cookie, body });
  assert.ok(res.status < 300, res.text);
  return res.data;
}

function assertError(res, status, code, message) {
  assert.equal(res.status, status, res.text);
  assert.equal(res.data.error.code, code);
  assert.ok(res.data.error.message);
  if (message) assert.equal(res.data.error.message, message);
}

// A new group. Naimul is the owner, and Rafi and Sadia are only names.
async function makeGroup(name = "Trip", owner = null) {
  const { cookie } = owner || (await signInTestUser());
  const body = { name, myName: "Naimul", people: ["Rafi", "Sadia"] };
  const { group, members } = await must("POST", "/groups", cookie, body);
  const path = `/groups/${group.id}`;
  const { token } = await must("GET", `${path}/link`, cookie);
  const ids = Object.fromEntries(members.map((member) => [member.name, member.id]));
  return { id: group.id, path, cookie, token, ids };
}

// A new user who takes a name in the group. Gives back the cookie.
async function join(group, name) {
  const { cookie } = await signInTestUser();
  await must("POST", `/join/${group.token}`, cookie, { memberId: group.ids[name] });
  return cookie;
}

const billBody = (group, payer, amount) => ({
  requestId: newId(),
  title: "Dinner",
  date: "2026-12-28",
  note: "",
  amount,
  payers: [{ memberId: group.ids[payer], amount }],
  splitType: "equal",
  people: Object.values(group.ids).map((memberId) => ({ memberId })),
});

const paymentBody = (group, from, to, amount) => ({
  requestId: newId(),
  from: group.ids[from],
  to: group.ids[to],
  amount,
  method: "cash",
  paidOn: "2026-12-29",
  note: "",
});

const addBill = async (group, payer, amount, cookie = group.cookie) =>
  (await must("POST", `${group.path}/expenses`, cookie, billBody(group, payer, amount))).expense;

const addPayment = async (group, from, to, amount, cookie = group.cookie) =>
  (await must("POST", `${group.path}/settlements`, cookie, paymentBody(group, from, to, amount)))
    .payment;

const change = (group, body, cookie = group.cookie) => call("PATCH", group.path, { cookie, body });
const remove = (group, cookie = group.cookie) => call("DELETE", group.path, { cookie });
const readGroup = (group, cookie = group.cookie) => must("GET", group.path, cookie);

// Everything in the database that belongs to one group, as text. Compare it before and after.
async function everything(groupId) {
  const found = await Promise.all([
    Group.find({ _id: groupId }).lean(),
    ...[Member, Expense, Settlement, Activity].map((Model) =>
      Model.find({ groupId }).sort({ _id: 1 }).lean(),
    ),
  ]);
  return JSON.stringify(found);
}
const NOTHING = "[[],[],[],[],[]]";

const historyOf = async (group) =>
  (await Activity.find({ groupId: group.id }).sort({ _id: 1 })).map((line) => line.type);

const OWNER_MESSAGE = "Only the person who takes care of the group can do this.";

// ---------- Rename ----------

test("rename: the new name is everywhere, with one line in the history", async () => {
  const group = await makeGroup("Trip");
  const rafi = await join(group, "Rafi");
  const before = await readGroup(group);

  const res = await change(group, { name: "  Cox's   Bazar trip " });
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(res.data, {
    group: { ...before.group, name: "Cox's Bazar trip", version: before.group.version + 1 },
  });
  assert.equal((await readGroup(group, rafi)).group.name, "Cox's Bazar trip");
  assert.equal((await must("GET", `/join/${group.token}`)).group.name, "Cox's Bazar trip");

  // The page "Activity" gets only the two names.
  const { lines } = await must("GET", "/activity", rafi);
  assert.deepEqual(
    { ...lines[0], id: null, createdAt: null },
    {
      id: null,
      createdAt: null,
      groupId: group.id,
      type: "group_renamed",
      actorMemberId: group.ids.Naimul,
      targetId: group.id,
      before: { name: "Trip" },
      after: { name: "Cox's Bazar trip" },
    },
  );
  assert.deepEqual(await historyOf(group), ["group_created", "member_joined", "group_renamed"]);
});

test("the same name or the same status again: 200, and nothing changes", async () => {
  const group = await makeGroup("Trip");
  const before = await everything(group.id);
  for (const body of [{ name: "Trip" }, { name: " Trip " }, { status: "active" }]) {
    assert.equal((await change(group, body)).status, 200);
  }
  assert.equal(await everything(group.id), before);

  await change(group, { status: "closed" });
  const closed = await everything(group.id);
  for (const body of [{ status: "closed" }, { name: "Trip" }]) {
    const res = await change(group, body);
    assert.equal(res.status, 200);
    assert.equal(res.data.group.status, "closed");
  }
  assert.equal(await everything(group.id), closed);
});

test("wrong input: 400 and nothing changes", async () => {
  const group = await makeGroup();
  const before = await everything(group.id);
  const wrong = [
    [{ name: "" }, "Please enter a group name."],
    [{ name: "   " }, "Please enter a group name."],
    [{ name: 5 }, "Please enter a group name."],
    [{ name: null }, "Please enter a group name."],
    [{ name: "x".repeat(61) }, "The group name can have at most 60 characters."],
    [{ status: "deleted" }],
    [{ status: null }],
    [{ name: "New", status: "closed" }],
    [{ ownerMemberId: group.ids.Rafi }],
    [{}],
    [[]],
    [undefined],
  ];
  for (const [body, message] of wrong) {
    assertError(await change(group, body), 400, "INVALID_INPUT", message);
  }
  assert.equal(await everything(group.id), before);

  // 60 characters are fine. Fields that we do not know are ignored.
  const res = await change(group, { name: "x".repeat(60), ownerMemberId: group.ids.Rafi });
  assert.equal(res.status, 200);
  assert.equal(res.data.group.ownerMemberId, group.ids.Naimul);
});

// ---------- Who may do it ----------

test("only the owner can rename, close, open again and delete", async () => {
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  const { cookie: stranger } = await signInTestUser();

  for (const status of ["active", "closed"]) {
    await change(group, { status });
    const before = await everything(group.id);
    for (const body of [{ name: "New" }, { status: "closed" }, { status: "active" }]) {
      assertError(await change(group, body, rafi), 403, "OWNER_ONLY", OWNER_MESSAGE);
      assertError(await change(group, body, stranger), 404, "GROUP_NOT_FOUND");
      assertError(await call("PATCH", group.path, { body }), 401, "NOT_SIGNED_IN");
      const other = { cookie: group.cookie, body, origin: "https://evil.example" };
      assertError(await call("PATCH", group.path, other), 403, "BAD_ORIGIN");
    }
    assertError(await remove(group, rafi), 403, "OWNER_ONLY", OWNER_MESSAGE);
    assertError(await remove(group, stranger), 404, "GROUP_NOT_FOUND");
    assertError(await call("DELETE", group.path), 401, "NOT_SIGNED_IN");
    assert.equal(await everything(group.id), before);
  }
  const wrongId = { ...group, path: "/groups/123" };
  assertError(await change(wrongId, { name: "New" }), 404, "GROUP_NOT_FOUND");
  assertError(await remove(wrongId), 404, "GROUP_NOT_FOUND");
});

// ---------- Close and open again ----------

test("close with open money and a waiting payment, then open again: all as before", async () => {
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  const bill = await addBill(group, "Naimul", 90000);
  const payment = await addPayment(group, "Rafi", "Naimul", 10000, rafi);
  const [mine, his] = [await readGroup(group), await readGroup(group, rafi)];
  const myGroups = await must("GET", "/groups", group.cookie);
  assert.equal(myGroups.youGet, 50000);

  const closed = await change(group, { status: "closed" });
  assert.equal(closed.status, 200);
  assert.equal(closed.data.group.status, "closed");

  // Everybody can still read it, and the money is the same. But nothing can change.
  const now = await readGroup(group, rafi);
  assert.deepEqual(now.balances, his.balances);
  assert.deepEqual(now.suggestedPayments, his.suggestedPayments);
  assert.equal(now.totalSpent, 90000);
  const list = await must("GET", "/groups", group.cookie);
  assert.equal(list.youGet, 50000); // a closed group still counts
  assert.deepEqual([list.groups[0].status, list.groups[0].toConfirm], ["closed", 0]);

  const before = await everything(group.id);
  const cookie = group.cookie;
  const tries = [
    ["POST", "/expenses", billBody(group, "Naimul", 300)],
    ["PATCH", `/expenses/${bill.id}`, { version: 1, ...billBody(group, "Naimul", 300) }],
    ["DELETE", `/expenses/${bill.id}`],
    ["POST", "/settlements", paymentBody(group, "Sadia", "Naimul", 300)],
    ["POST", `/settlements/${payment.id}/confirm`],
    ["POST", `/settlements/${payment.id}/reject`],
    ["POST", "/members", { name: "Tanvir" }],
    ["PATCH", "", { name: "New name" }],
  ];
  for (const [method, path, body] of tries) {
    const res = await call(method, group.path + path, { cookie, body });
    assertError(res, 409, "GROUP_CLOSED");
  }
  const { cookie: friend } = await signInTestUser();
  const joining = { cookie: friend, body: { memberId: group.ids.Sadia } };
  assertError(await call("POST", `/join/${group.token}`, joining), 409, "GROUP_CLOSED");
  assert.equal(await everything(group.id), before);

  assert.equal((await change(group, { status: "active" })).data.group.status, "active");
  const sameAs = (old) => ({ ...old, group: { ...old.group, version: old.group.version + 2 } });
  assert.deepEqual(await readGroup(group), sameAs(mine));
  assert.deepEqual(await readGroup(group, rafi), sameAs(his));
  assert.deepEqual((await must("GET", "/groups", cookie)).groups, myGroups.groups);
  await must("POST", `${group.path}/settlements/${payment.id}/confirm`, cookie);
  await addBill(group, "Rafi", 300, rafi);

  const types = (await must("GET", "/activity", rafi)).lines.map((line) => line.type);
  assert.deepEqual(types.slice(0, 4), [
    "expense_added",
    "payment_confirmed",
    "group_reopened",
    "group_closed",
  ]);
});

test("closing and a new bill at the same moment: the bill is saved before, or not at all", async () => {
  for (let i = 0; i < 10; i += 1) {
    const group = await makeGroup();
    const [closing, adding] = await Promise.all([
      change(group, { status: "closed" }),
      call("POST", `${group.path}/expenses`, {
        cookie: group.cookie,
        body: billBody(group, "Naimul", 300),
      }),
    ]);
    assert.equal(closing.status, 200, closing.text);
    if (adding.status !== 201) assertError(adding, 409, "GROUP_CLOSED");

    const isSaved = adding.status === 201;
    assert.equal(await Expense.countDocuments({ groupId: group.id }), isSaved ? 1 : 0);
    const history = await historyOf(group);
    assert.equal(history.at(-1), "group_closed");
    assert.equal(history.length, isSaved ? 3 : 2);
    assert.equal((await readGroup(group)).group.version, isSaved ? 3 : 2);
  }
});

test("the same change twice at the same moment gives one line in the history", async () => {
  const group = await makeGroup();
  for (const body of [{ name: "New" }, { status: "closed" }, { status: "active" }]) {
    const answers = await Promise.all([1, 2, 3].map(() => change(group, body)));
    assert.deepEqual(answers.map((res) => res.status), [200, 200, 200]);
  }
  assert.deepEqual(await historyOf(group), [
    "group_created",
    "group_renamed",
    "group_closed",
    "group_reopened",
  ]);
});

// ---------- Delete ----------

test("delete: nothing of the group is left, and other groups stay the same", async () => {
  const owner = await signInTestUser();
  const group = await makeGroup("Trip", owner);
  const other = await makeGroup("Office lunch", owner);
  for (const one of [group, other]) {
    const bill = await addBill(one, "Rafi", 90000);
    await must("DELETE", `${one.path}/expenses/${bill.id}`, one.cookie);
    await addBill(one, "Naimul", 60000);
    await addPayment(one, "Rafi", "Naimul", 10000);
  }
  const otherBefore = await everything(other.id);

  const res = await remove(group);
  assert.deepEqual([res.status, res.text], [204, ""]);
  assert.equal(await everything(group.id), NOTHING);
  assert.equal(await everything(other.id), otherBefore);

  assertError(await call("GET", `/join/${group.token}`), 404, "LINK_NOT_FOUND");
  const { cookie: friend } = await signInTestUser();
  const joining = { cookie: friend, body: { memberId: group.ids.Rafi } };
  assertError(await call("POST", `/join/${group.token}`, joining), 404, "LINK_NOT_FOUND");
  assertError(await remove(group), 404, "GROUP_NOT_FOUND"); // a second tap
  assertError(await call("GET", group.path, { cookie: owner.cookie }), 404, "GROUP_NOT_FOUND");

  const list = await must("GET", "/groups", owner.cookie);
  assert.deepEqual(list.groups.map((one) => one.id), [other.id]);
  assert.equal(list.youGet, 30000);
  const { lines } = await must("GET", "/activity", owner.cookie);
  assert.ok(lines.length > 0 && lines.every((line) => line.groupId === other.id));
});

test("delete: not while somebody else has joined, but then closing works", async () => {
  const group = await makeGroup();
  await join(group, "Rafi");
  const before = await everything(group.id);
  const message = "Other people are in this group, so you can only close it.";
  assertError(await remove(group), 409, "OTHERS_JOINED", message);
  assert.equal(await everything(group.id), before);

  await change(group, { status: "closed" });
  assertError(await remove(group), 409, "OTHERS_JOINED", message);

  // Nobody is connected any more. A closed group can be deleted too.
  await must("POST", `${group.path}/members/${group.ids.Rafi}/disconnect`, group.cookie);
  assert.equal((await remove(group)).status, 204);
  assert.equal(await everything(group.id), NOTHING);
});

test("delete and join at the same moment, 20 times: only one of the two wins", async (t) => {
  let deleted = 0;
  for (let i = 0; i < 20; i += 1) {
    const group = await makeGroup();
    await addBill(group, "Naimul", 300);
    const { cookie } = await signInTestUser();
    const body = i % 2 ? { memberId: group.ids.Rafi } : { name: "Tanvir" };

    // Joining needs more steps before it locks the group. So the delete starts a bit later each
    // time, and both of them win sometimes.
    const [joined, removed] = await Promise.all([
      call("POST", `/join/${group.token}`, { cookie, body }),
      sleep(i).then(() => remove(group)),
    ]);

    if (removed.status === 204) {
      deleted += 1;
      assertError(joined, 404, "LINK_NOT_FOUND");
      assert.equal(await everything(group.id), NOTHING);
    } else {
      assertError(removed, 409, "OTHERS_JOINED");
      assert.equal(joined.status, 200, joined.text);
      assert.equal((await readGroup(group, cookie)).expenses.length, 1);
      assert.equal(await Member.countDocuments({ groupId: group.id, userId: { $ne: null } }), 2);
    }
  }
  t.diagnostic(`deleted ${deleted} times, joined ${20 - deleted} times`);
});

test("delete and another change of the owner at the same moment: nothing stays behind", async () => {
  for (let i = 0; i < 5; i += 1) {
    const group = await makeGroup();
    const { cookie, path } = group;
    const answers = await Promise.all([
      remove(group),
      change(group, { name: "New" }),
      change(group, { status: "closed" }),
      call("POST", `${path}/link/reset`, { cookie }),
      call("POST", `${path}/members`, { cookie, body: { name: "Tanvir" } }),
      call("POST", `${path}/expenses`, { cookie, body: billBody(group, "Rafi", 300) }),
      call("POST", `${path}/settlements`, { cookie, body: paymentBody(group, "Rafi", "Sadia", 3) }),
    ]);
    assert.equal(answers[0].status, 204, answers[0].text);
    for (const res of answers) assert.ok([200, 201, 204, 404, 409].includes(res.status), res.text);
    assert.equal(await everything(group.id), NOTHING);
  }
});

// ---------- When saving fails ----------

test("if the last step fails, nothing is changed", async (t) => {
  t.mock.method(console, "error", () => {}); // keep the test output clean
  const group = await makeGroup();
  await addBill(group, "Naimul", 300);
  const before = await everything(group.id);
  const fail = async () => {
    throw new Error("the database stopped");
  };

  const create = t.mock.method(Activity, "create");
  for (const body of [{ name: "New" }, { status: "closed" }]) {
    create.mock.mockImplementationOnce(fail);
    assertError(await change(group, body), 500, "SERVER_ERROR");
  }
  // The bills, the payments, the history and the members are erased already, but not the group.
  t.mock.method(Group, "deleteOne").mock.mockImplementationOnce(fail);
  assertError(await remove(group), 500, "SERVER_ERROR");

  assert.equal(await everything(group.id), before);
});
