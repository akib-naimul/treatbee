const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { startTestServer, signInTestUser, WEB_URL } = require("../testHelpers/startTestServer");
const { getBalances } = require("../src/services/balances");
const Expense = require("../src/models/Expense");
const Group = require("../src/models/Group");
const Member = require("../src/models/Member");

const testServer = startTestServer();

// ---------- Small helpers ----------

const taka = (amount) => amount * 100; // the code uses poisha
const sum = (amounts) => amounts.reduce((total, amount) => total + amount, 0);

// Send one request. Gives back the status and the JSON answer.
async function call(method, path, cookie, body) {
  const res = await fetch(`${testServer.address}/api/groups${path}`, {
    method,
    headers: {
      Origin: WEB_URL,
      ...(cookie && { Cookie: cookie }),
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, text, data: JSON.parse(text) };
}

// The same, for a request that must work. Gives back only the answer.
async function mustCall(...request) {
  const res = await call(...request);
  assert.ok(res.status < 300, res.text);
  return res.data;
}

// A new group. `ids` has the member id of every name. The first name is the owner.
async function makeGroup(names, { cookie } = {}) {
  cookie ||= (await signInTestUser()).cookie;
  const [myName, ...people] = names;
  const data = await mustCall("POST", "", cookie, { name: "Trip", myName, people });
  const ids = Object.fromEntries(data.members.map(({ id, name }) => [name, id]));
  return { id: data.group.id, cookie, ids };
}

// Connect a new user to a name. Gives back the cookie.
async function joinAs(group, name, user) {
  user ||= await signInTestUser();
  await Member.updateOne({ _id: group.ids[name] }, { userId: user.user._id });
  return user.cookie;
}

// The body of a bill. `paid` is { name: taka }. Without `changes` it is an equal split.
function makeBill(group, paid, names = Object.keys(group.ids), changes = {}) {
  const payers = Object.entries(paid).map(([name, amount]) => ({
    memberId: group.ids[name],
    amount: taka(amount),
  }));
  return {
    title: "Dinner",
    date: "2026-12-28",
    amount: sum(payers.map((payer) => payer.amount)),
    payers,
    splitType: "equal",
    people: names.map((name) => ({ memberId: group.ids[name] })),
    ...changes,
  };
}

async function add(group, ...bill) {
  const body = { requestId: crypto.randomUUID(), ...makeBill(group, ...bill) };
  return (await mustCall("POST", `/${group.id}/expenses`, group.cookie, body)).expense;
}

const read = (group, cookie = group.cookie) => mustCall("GET", `/${group.id}`, cookie);
const readAll = (cookie) => mustCall("GET", "", cookie);

// The balances of a group in taka: { You: 200, Rafi: -100, Sadia: -100 }
async function balancesOf(group) {
  const { balances } = await read(group);
  assert.equal(sum(balances.map((row) => row.amount)), 0);
  assert.deepEqual(balances.map((row) => row.memberId), Object.values(group.ids)); // the order
  return Object.fromEntries(
    Object.keys(group.ids).map((name, i) => [name, balances[i].amount / 100]),
  );
}

const SQUARE = { You: 0, Rafi: 0, Sadia: 0 };

// ---------- The group page ----------

test("the worked example of the plan: every balance and the total", async () => {
  const everyone = ["You", "Rafi", "Sadia", "Tanvir", "Nusrat"];
  const group = await makeGroup(everyone);
  await add(group, { You: 6500 });
  await add(group, { Rafi: 12000 });
  await add(group, { Tanvir: 1600 }, ["You", "Rafi", "Sadia", "Tanvir"]);
  await add(group, { Sadia: 4850 });
  await add(group, { You: 1250 });

  const expected = { You: 2430, Rafi: 6680, Sadia: -470, Tanvir: -3720, Nusrat: -4920 };
  assert.deepEqual(await balancesOf(group), expected);
  assert.equal((await read(group)).totalSpent, taka(26200));

  // Everybody sees the same balances, and their own one on Home.
  for (const name of everyone) {
    const cookie = name === "You" ? group.cookie : await joinAs(group, name);
    assert.deepEqual((await read(group, cookie)).balances, (await read(group)).balances);
    const home = await readAll(cookie);
    const mine = taka(expected[name]);
    assert.equal(home.groups[0].myBalance, mine);
    assert.deepEqual([home.youGet, home.youOwe], [Math.max(mine, 0), Math.max(-mine, 0)]);
  }
});

test("a group without bills: everybody is at 0", async () => {
  const group = await makeGroup(["You", "Rafi", "Sadia"]);
  assert.deepEqual(await balancesOf(group), SQUARE);
  assert.equal((await read(group)).totalSpent, 0);
});

test("two payers, and a payer who is not in the split", async () => {
  const group = await makeGroup(["You", "Rafi", "Sadia"]);
  await add(group, { You: 100, Rafi: 200 });
  assert.deepEqual(await balancesOf(group), { You: 0, Rafi: 100, Sadia: -100 });
  await add(group, { You: 50 }, ["Sadia"]);
  assert.deepEqual(await balancesOf(group), { You: 50, Rafi: 100, Sadia: -150 });
});

test("a treat changes no balance, but it is in the total", async () => {
  const group = await makeGroup(["You", "Rafi", "Sadia"]);
  await add(group, { You: 300 });
  const before = await balancesOf(group);
  const treat = { splitType: "treat", people: undefined };
  await add(group, { Rafi: 900 }, [], treat);
  await add(group, { Rafi: 100, Sadia: 200 }, [], treat);
  assert.deepEqual(await balancesOf(group), before);
  assert.equal((await read(group)).totalSpent, taka(1500));
});

test("deleting, restoring and editing a bill change the balances", async () => {
  const group = await makeGroup(["You", "Rafi", "Sadia"]);
  const { id } = await add(group, { You: 300 });
  const path = `/${group.id}/expenses/${id}`;
  const before = { You: 200, Rafi: -100, Sadia: -100 };
  assert.deepEqual(await balancesOf(group), before);

  await mustCall("DELETE", path, group.cookie);
  assert.deepEqual(await balancesOf(group), SQUARE);
  assert.equal((await read(group)).totalSpent, 0);
  const home = await readAll(group.cookie);
  assert.deepEqual([home.youGet, home.groups[0].myBalance, home.groups[0].lastBillAt], [0, 0, null]);

  await mustCall("POST", `${path}/restore`, group.cookie);
  assert.deepEqual(await balancesOf(group), before);
  assert.equal((await read(group)).totalSpent, taka(300));

  await mustCall("PATCH", path, group.cookie, { version: 1, ...makeBill(group, { Rafi: 600 }) });
  assert.deepEqual(await balancesOf(group), { You: -200, Rafi: 400, Sadia: -200 });
  assert.equal((await read(group)).totalSpent, taka(600));
});

test("a person who left still counts", async () => {
  const group = await makeGroup(["You", "Rafi", "Sadia"]);
  await add(group, { You: 300 });
  await Member.updateOne({ _id: group.ids.Rafi }, { status: "left" });
  assert.deepEqual(await balancesOf(group), { You: 200, Rafi: -100, Sadia: -100 });

  const { members } = await read(group);
  assert.deepEqual(members.map((member) => member.name), ["You", "Sadia"]);
  const [home] = (await readAll(group.cookie)).groups;
  assert.deepEqual([home.memberCount, home.myBalance], [2, taka(200)]);
});

test("wrong data gives an error and never wrong numbers", async (t) => {
  const people = [{ id: "a" }, { id: "b" }];
  const bill = (paid, share, who = "b") => ({
    payers: [{ memberId: "a", amount: paid }],
    splits: [{ memberId: who, amount: share }],
  });
  assert.deepEqual(getBalances(people, [bill(100, 100)], []), { a: 100, b: -100 });
  assert.throws(() => getBalances(people, [bill(100, 99)], []), /do not add up to 0/);
  assert.throws(() => getBalances(people, [bill(100, 100, "stranger")], []), /do not add up to 0/);

  // The same through the API: somebody changed a share in the database.
  const group = await makeGroup(["You", "Rafi", "Sadia"]);
  const { id } = await add(group, { You: 300 });
  await Expense.collection.updateOne(
    { groupId: (await Expense.findById(id)).groupId },
    { $set: { "splits.0.amount": 1 } },
  );
  t.mock.method(console, "error", () => {}); // keep the test output clean
  for (const path of [`/${group.id}`, ""]) {
    const res = await call("GET", path, group.cookie);
    assert.equal(res.status, 500);
    assert.deepEqual(Object.keys(res.data), ["error"]);
  }
});

// ---------- Home ----------

test("getting in one group and owing in another: two separate sums", async () => {
  const me = await signInTestUser();
  const people = ["You", "Rafi", "Sadia"];
  const [first, second, third, fourth] = [
    await makeGroup(people, me),
    await makeGroup(people, me),
    await makeGroup(people, me),
    await makeGroup(people, me),
  ];
  await add(first, { You: 300 }); // I get 200
  await add(second, { Rafi: 600 }); // I owe 200
  await add(third, { You: 30 }); // I get 20
  await add(third, { You: 30 }); // and 20 more
  const home = await readAll(me.cookie);
  assert.deepEqual([home.youGet, home.youOwe], [taka(240), taka(200)]);
  const mine = Object.fromEntries(home.groups.map((group) => [group.id, group.myBalance]));
  assert.deepEqual(mine, {
    [first.id]: taka(200),
    [second.id]: taka(-200),
    [third.id]: taka(40),
    [fourth.id]: 0,
  });
});

test("lastBillAt is when the newest bill was added, not the date of the bill", async () => {
  const group = await makeGroup(["You", "Rafi"]);
  const older = await add(group, { You: 10 }, undefined, { date: "2026-12-31" });
  const newer = await add(group, { You: 10 }, undefined, { date: "2026-01-01" });
  const lastBillAt = async () => (await readAll(group.cookie)).groups[0].lastBillAt;
  assert.equal(await lastBillAt(), newer.createdAt);
  await mustCall("DELETE", `/${group.id}/expenses/${newer.id}`, group.cookie);
  assert.equal(await lastBillAt(), older.createdAt);
});

test("nobody sees the balance of a group they are not in", async () => {
  const group = await makeGroup(["You", "Rafi"]);
  await add(group, { You: 300 });
  const stranger = await makeGroup(["You", "Rafi"]); // has an own group
  assert.equal((await call("GET", `/${group.id}`, stranger.cookie)).status, 404);

  const home = await readAll(stranger.cookie);
  assert.deepEqual([home.youGet, home.youOwe], [0, 0]);
  assert.deepEqual(home.groups.map(({ id }) => id), [stranger.id]);

  // I am out of the group: it is not in my list and not in my sums any more.
  await Member.updateOne({ _id: group.ids.You }, { status: "left" });
  const nothing = { youGet: 0, youOwe: 0, lastNewsAt: null, groups: [] };
  assert.deepEqual(await readAll(group.cookie), nothing);
});

test("Home asks for the bills of all groups with one query", async (t) => {
  const me = await signInTestUser();
  for (let i = 0; i < 4; i += 1) await add(await makeGroup(["You", "Rafi"], me), { You: 100 });
  const find = t.mock.method(Expense, "find");
  const members = t.mock.method(Member, "find");
  assert.equal((await readAll(me.cookie)).youGet, taka(200));
  assert.equal(find.mock.callCount(), 1);
  assert.equal(members.mock.callCount(), 3); // my names, my merged names, and everybody in my groups
});

test("reading the people of a group uses an index", async () => {
  const group = await makeGroup(["You", "Rafi"]);
  await Member.init(); // wait until the indexes are ready
  const { groupId } = await Member.findById(group.ids.You);
  const plan = await Member.find({ groupId }).sort({ _id: 1 }).explain("executionStats");
  assert.equal(plan.executionStats.totalDocsExamined, 2);
  assert.ok(await Group.countDocuments() > 1); // there are more groups than this one
});

// ---------- Random groups ----------

test("200 random bills: always 0 together, and the same as counting by hand", async () => {
  const random = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
  const names = ["You", "Rafi", "Sadia", "Tanvir", "Nusrat"];
  const group = await makeGroup(names);
  const paid = Object.fromEntries(names.map((name) => [name, 0]));
  const shares = { ...paid };
  const nameOf = Object.fromEntries(names.map((name) => [group.ids[name], name]));

  const bills = Array.from({ length: 200 }, () => {
    const payer = names[random(0, 4)];
    const sharers = names.filter(() => random(0, 1) === 1);
    return [{ [payer]: random(1, 100000) }, sharers.length > 0 ? sharers : ["You"]];
  });
  for (const bill of bills) {
    const { payers, splits } = await add(group, ...bill);
    for (const payer of payers) paid[nameOf[payer.memberId]] += payer.amount;
    for (const split of splits) shares[nameOf[split.memberId]] += split.amount;
  }
  const expected = Object.fromEntries(names.map((name) => [name, (paid[name] - shares[name]) / 100]));
  assert.deepEqual(await balancesOf(group), expected);
  assert.equal((await read(group)).totalSpent, sum(Object.values(paid)));
});
