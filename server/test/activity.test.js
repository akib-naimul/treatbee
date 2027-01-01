const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { startTestServer, signInTestUser, WEB_URL } = require("../testHelpers/startTestServer");
const Activity = require("../src/models/Activity");
const Group = require("../src/models/Group");
const Member = require("../src/models/Member");

const testServer = startTestServer();

// ---------- Small helpers ----------

const newId = () => crypto.randomUUID();
const NOTHING = { lines: [], groups: [], hasMore: false };

async function call(method, path, { cookie, body } = {}) {
  const res = await fetch(`${testServer.address}/api${path}`, {
    method,
    headers: {
      Origin: WEB_URL,
      ...(cookie && { Cookie: cookie }),
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, data: JSON.parse(text) };
}

async function must(method, path, cookie, body) {
  const res = await call(method, path, { cookie, body });
  assert.ok(res.status === 200 || res.status === 201, res.text);
  return res.data;
}

// A new group. The first name is the owner, and everybody else joins too.
async function makeGroup(name, [owner, ...others]) {
  const cookies = { [owner.name]: owner.cookie };
  const body = { name, myName: owner.name, people: others.map((person) => person.name) };
  const { group, members } = await must("POST", "/groups", owner.cookie, body);
  const ids = Object.fromEntries(members.map((member) => [member.name, member.id]));
  for (const person of others) {
    await Member.updateOne({ _id: ids[person.name] }, { userId: person.user._id });
    cookies[person.name] = person.cookie;
  }
  return { id: group.id, ids, cookies };
}

const newPerson = async (name) => ({ name, ...(await signInTestUser()) });

const billBody = (group, payer, amount, title) => ({
  requestId: newId(),
  title,
  date: "2026-12-28",
  note: "secret note",
  amount,
  payers: [{ memberId: group.ids[payer], amount }],
  splitType: "equal",
  people: Object.values(group.ids).map((memberId) => ({ memberId })),
});

async function addBill(group, who, amount = 30000, title = "Dinner") {
  const body = billBody(group, who, amount, title);
  return (await must("POST", `/groups/${group.id}/expenses`, group.cookies[who], body)).expense;
}

async function pay(group, who, from, to, amount) {
  const body = {
    requestId: newId(),
    from: group.ids[from],
    to: group.ids[to],
    amount,
    method: "bkash",
    paidOn: "2026-12-29",
    note: "secret note",
  };
  return (await must("POST", `/groups/${group.id}/settlements`, group.cookies[who], body)).payment;
}

const read = (cookie, before) =>
  must("GET", `/activity${before ? `?before=${before}` : ""}`, cookie);

const lastNewsAt = async (cookie) => (await must("GET", "/groups", cookie)).lastNewsAt;

// ---------- The list ----------

test("every kind of line, with only the fields that the page needs", async () => {
  const [naimul, rafi, nusrat] = [
    await newPerson("Naimul"),
    await newPerson("Rafi"),
    await newPerson("Nusrat"),
  ];
  const group = await makeGroup("Cox's Bazar", [naimul, rafi, nusrat]);
  const path = `/groups/${group.id}`;

  const bill = await addBill(group, "Rafi", 458000, "Seafood");
  const edit = { version: 1, ...billBody(group, "Rafi", 485000, "Seafood dinner") };
  await must("PATCH", `${path}/expenses/${bill.id}`, rafi.cookie, edit);
  await must("DELETE", `${path}/expenses/${bill.id}`, naimul.cookie);
  await must("POST", `${path}/expenses/${bill.id}/restore`, naimul.cookie);

  const first = await pay(group, "Nusrat", "Nusrat", "Rafi", 100000);
  await must("POST", `${path}/settlements/${first.id}/confirm`, rafi.cookie);
  const second = await pay(group, "Naimul", "Nusrat", "Rafi", 5000);
  await must("POST", `${path}/settlements/${second.id}/reject`, rafi.cookie);
  const third = await pay(group, "Nusrat", "Nusrat", "Naimul", 7000);
  await must("POST", `${path}/settlements/${third.id}/cancel`, nusrat.cookie);

  const { member } = await must("POST", `${path}/members`, naimul.cookie, { name: "Sadia" });
  const { token } = await must("POST", `${path}/link/reset`, naimul.cookie);
  const sadia = await newPerson("Sadia");
  await must("POST", `/join/${token}`, sadia.cookie, { memberId: member.id });
  await must("POST", `${path}/members/${member.id}/disconnect`, naimul.cookie);

  const res = await call("GET", "/activity", { cookie: nusrat.cookie });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.doesNotMatch(res.text, /requestId|token|secret note|userId|email|splits|note/i);
  assert.ok(!res.text.includes(token));

  const { lines, groups, hasMore } = res.data;
  assert.equal(hasMore, false);
  const names = [...Object.keys(group.ids), "Sadia"];
  const ids = { ...group.ids, Sadia: member.id };
  assert.deepEqual(groups, [
    {
      id: group.id,
      name: "Cox's Bazar",
      myMemberId: ids.Nusrat,
      members: names.map((name) => ({ id: ids[name], name, joined: name !== "Sadia" })),
      mergedMembers: [],
    },
  ]);

  const money = (from, to, amount) => ({ after: { from: ids[from], to: ids[to], amount } });
  const oldBill = { title: "Seafood", amount: 458000 };
  const newBill = { title: "Seafood dinner", amount: 485000 };
  const expected = [
    ["group_created", "Naimul", group.id, {}],
    ["expense_added", "Rafi", bill.id, { after: oldBill }],
    ["expense_changed", "Rafi", bill.id, { before: oldBill, after: newBill }],
    ["expense_deleted", "Naimul", bill.id, { before: newBill }],
    ["expense_restored", "Naimul", bill.id, { after: newBill }],
    ["payment_recorded", "Nusrat", first.id, money("Nusrat", "Rafi", 100000)],
    ["payment_confirmed", "Rafi", first.id, money("Nusrat", "Rafi", 100000)],
    ["payment_recorded", "Naimul", second.id, money("Nusrat", "Rafi", 5000)],
    ["payment_rejected", "Rafi", second.id, money("Nusrat", "Rafi", 5000)],
    ["payment_recorded", "Nusrat", third.id, money("Nusrat", "Naimul", 7000)],
    ["payment_cancelled", "Nusrat", third.id, money("Nusrat", "Naimul", 7000)],
    ["member_added", "Naimul", ids.Sadia, {}],
    ["link_reset", "Naimul", group.id, {}],
    ["member_joined", "Sadia", ids.Sadia, {}],
    ["member_disconnected", "Naimul", ids.Sadia, {}],
  ].map(([type, actor, targetId, values]) => ({
    type,
    groupId: group.id,
    actorMemberId: ids[actor],
    targetId,
    ...values,
  }));
  // Newest first. Each line also has an id and a time.
  const saved = await Activity.find({ groupId: group.id }).sort({ _id: -1 });
  assert.deepEqual(
    lines,
    expected.reverse().map((line, i) => ({
      id: saved[i].id,
      createdAt: saved[i].createdAt.toJSON(),
      ...line,
    })),
  );
});

test("no groups: an empty list and no news", async () => {
  const { cookie } = await signInTestUser();
  assert.deepEqual(await read(cookie), NOTHING);
  assert.equal(await lastNewsAt(cookie), null);
});

test("100 lines in three groups: 30 at a time, while a friend adds new ones", async () => {
  const [me, friend] = [await newPerson("Naimul"), await newPerson("Rafi")];
  const groups = [];
  for (const name of ["One", "Two", "Three"]) groups.push(await makeGroup(name, [me, friend]));
  // Three lines are there already: each group was made.
  const rows = Array.from({ length: 97 }, (_, i) => ({
    groupId: groups[i % 3].id,
    actorMemberId: groups[i % 3].ids.Rafi,
    type: "member_added",
    targetId: groups[i % 3].ids.Rafi,
  }));
  await Activity.create(rows, { ordered: true });
  const all = (await Activity.find({ groupId: { $in: groups.map(({ id }) => id) } }).sort({ _id: -1 }))
    .map((line) => line.id);
  assert.equal(all.length, 100);

  const seen = [];
  const counts = [];
  let page;
  do {
    page = await read(me.cookie, seen.at(-1));
    seen.push(...page.lines.map((line) => line.id));
    counts.push(page.lines.length);
    await addBill(groups[0], "Rafi"); // must not move the older lines
  } while (page.hasMore);
  assert.deepEqual(counts, [30, 30, 30, 10]);
  assert.deepEqual(seen, all); // each line once, in the right order
});

test("exactly 30 lines: there is nothing more", async () => {
  const me = await newPerson("Naimul");
  const group = await makeGroup("One", [me]);
  const row = { groupId: group.id, actorMemberId: group.ids.Naimul, type: "member_added" };
  await Activity.insertMany(Array(29).fill(row));
  const page = await read(me.cookie);
  assert.deepEqual([page.lines.length, page.hasMore], [30, false]);
  // Older than the oldest line: nothing, and no error.
  assert.deepEqual(await read(me.cookie, page.lines.at(-1).id), NOTHING);
});

test("groups has only the groups of these lines", async () => {
  const me = await newPerson("Naimul");
  await makeGroup("Old", [me]);
  const group = await makeGroup("New", [me]);
  const row = { groupId: group.id, actorMemberId: group.ids.Naimul, type: "member_added" };
  await Activity.insertMany(Array(30).fill(row));
  const page = await read(me.cookie);
  assert.deepEqual(page.groups.map(({ name }) => name), ["New"]);
  const older = await read(me.cookie, page.lines.at(-1).id);
  assert.deepEqual(older.groups.map(({ name }) => name).sort(), ["New", "Old"]);
});

test("a wrong id gives 400", async () => {
  const { cookie } = await signInTestUser();
  const wrong = ["", "abc", "123456789012", "z".repeat(24), "0".repeat(25)].map((id) => `before=${id}`);
  const id = "0".repeat(24);
  for (const query of [...wrong, `before=${id}&before=${id}`]) {
    const res = await call("GET", `/activity?${query}`, { cookie });
    assert.equal(res.status, 400, query);
    assert.equal(res.data.error.code, "INVALID_INPUT");
  }
  assert.deepEqual(await read(cookie, id), NOTHING);
});

test("signed out gives 401", async () => {
  assert.equal((await call("GET", "/activity")).status, 401);
});

// ---------- Who sees what ----------

test("nobody sees a line of a group they are not in", async () => {
  const [me, friend] = [await newPerson("Naimul"), await newPerson("Rafi")];
  const stranger = await newPerson("Stranger");
  const secret = await makeGroup("Secret", [me, friend]);
  const other = await makeGroup("Other", [stranger]);
  await addBill(secret, "Rafi");
  const [newest] = (await read(me.cookie)).lines;

  // Also not with the id of a line in another group.
  for (const before of [undefined, newest.id, "f".repeat(24)]) {
    const res = await call("GET", `/activity${before ? `?before=${before}` : ""}`, stranger);
    assert.ok(!res.text.includes("Secret") && !res.text.includes(secret.id), res.text);
    assert.ok(res.data.lines.every((line) => line.groupId === other.id));
  }
  assert.equal(await lastNewsAt(stranger.cookie), null);
});

test("after I am disconnected or left, I see nothing of the group", async () => {
  const [me, friend] = [await newPerson("Naimul"), await newPerson("Rafi")];
  const group = await makeGroup("One", [me, friend]);
  await addBill(group, "Naimul");
  assert.equal((await read(friend.cookie)).lines.length, 2);
  assert.notEqual(await lastNewsAt(friend.cookie), null);

  await must("POST", `/groups/${group.id}/members/${group.ids.Rafi}/disconnect`, me.cookie);
  assert.deepEqual(await read(friend.cookie), NOTHING);
  assert.equal(await lastNewsAt(friend.cookie), null);

  await Member.updateOne({ _id: group.ids.Naimul }, { status: "left" });
  assert.deepEqual(await read(me.cookie), NOTHING);
  assert.equal(await lastNewsAt(me.cookie), null);
});

test("people who left still have a name, and a closed group is still there", async () => {
  const [me, friend] = [await newPerson("Naimul"), await newPerson("Rafi")];
  const group = await makeGroup("One", [me, friend]);
  await addBill(group, "Rafi");
  await Member.updateOne({ _id: group.ids.Rafi }, { status: "left" });
  await Group.updateOne({ _id: group.id }, { status: "closed" });
  const { lines, groups } = await read(me.cookie);
  assert.equal(lines[0].actorMemberId, group.ids.Rafi);
  assert.ok(groups[0].members.some(({ id, name }) => id === group.ids.Rafi && name === "Rafi"));
});

// ---------- lastNewsAt ----------

test("lastNewsAt: the last thing that somebody else did, in all my groups", async () => {
  const [me, friend] = [await newPerson("Naimul"), await newPerson("Rafi")];
  const one = await makeGroup("One", [me, friend]);
  const two = await makeGroup("Two", [me, friend]);
  assert.equal(await lastNewsAt(me.cookie), null); // only I did something

  await addBill(one, "Rafi");
  const [line] = (await read(me.cookie)).lines;
  assert.equal(await lastNewsAt(me.cookie), line.createdAt);

  await addBill(two, "Naimul"); // my own bill is no news for me, but it is for Rafi
  assert.equal(await lastNewsAt(me.cookie), line.createdAt);
  const [mine] = (await read(friend.cookie)).lines;
  assert.equal(await lastNewsAt(friend.cookie), mine.createdAt);
});

test("the list uses the new index, and does not read all lines", async () => {
  const me = await newPerson("Naimul");
  const group = await makeGroup("One", [me]);
  const row = { groupId: group.id, actorMemberId: group.ids.Naimul, type: "member_added" };
  await Activity.insertMany(Array(500).fill(row));
  const plan = await Activity.find({ groupId: { $in: [group.id] } })
    .sort({ _id: -1 })
    .limit(31)
    .explain("executionStats");
  assert.match(JSON.stringify(plan.queryPlanner.winningPlan), /groupId_1__id_-1/);
  assert.ok(plan.executionStats.totalDocsExamined <= 31);
});
