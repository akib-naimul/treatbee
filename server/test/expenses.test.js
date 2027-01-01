const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { startTestServer, signInTestUser, WEB_URL } = require("../testHelpers/startTestServer");
const { computeBalances } = require("../src/lib/money");
const { createGroup } = require("../src/services/groups");
const { addExpense } = require("../src/services/expenses");
const Group = require("../src/models/Group");
const Member = require("../src/models/Member");
const Expense = require("../src/models/Expense");
const Activity = require("../src/models/Activity");

const testServer = startTestServer();

// ---------- Small helpers ----------

const taka = (amount) => amount * 100; // the code uses poisha
const newId = () => crypto.randomUUID();
const sum = (rows) => rows.reduce((total, row) => total + row.amount, 0);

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
  return { status: res.status, text, data: JSON.parse(text) };
}

// A new group from a new owner. `ids` has the member id of every name.
async function makeGroup(names = ["You", "Rafi", "Sadia"]) {
  const { user, cookie } = await signInTestUser();
  const [myName, ...people] = names;
  const res = await call("POST", "", { cookie, body: { name: "Cox's Bazar", myName, people } });
  assert.equal(res.status, 201, res.text);
  const ids = Object.fromEntries(res.data.members.map(({ id, name }) => [name, id]));
  return { id: res.data.group.id, user, cookie, ids };
}

// Connect a new signed-in user to a name in the group. Gives back the cookie.
async function joinAs(group, name) {
  const { user, cookie } = await signInTestUser();
  await Member.updateOne({ _id: group.ids[name] }, { userId: user._id });
  return cookie;
}

// The body of a bill. Without changes: 300 taka, paid by You, split between everybody.
function makeBill(group, changes = {}) {
  const amount = changes.amount ?? taka(300);
  return {
    title: "Dinner",
    date: "2026-12-28",
    note: "",
    amount,
    payers: [{ memberId: group.ids.You, amount }],
    splitType: "equal",
    people: Object.values(group.ids).map((memberId) => ({ memberId })),
    ...changes,
  };
}

const post = (group, body, cookie = group.cookie) =>
  call("POST", `/${group.id}/expenses`, { cookie, body: { requestId: newId(), ...body } });
const patch = (group, id, body, cookie = group.cookie) =>
  call("PATCH", `/${group.id}/expenses/${id}`, { cookie, body });
const remove = (group, id, cookie = group.cookie) =>
  call("DELETE", `/${group.id}/expenses/${id}`, { cookie });
const restore = (group, id, cookie = group.cookie) =>
  call("POST", `/${group.id}/expenses/${id}/restore`, { cookie });

// Add a bill that must work. Gives back the bill from the answer.
async function add(group, changes, cookie) {
  const res = await post(group, makeBill(group, changes), cookie);
  assert.equal(res.status, 201, res.text);
  return res.data.expense;
}

async function readExpenses(group, cookie = group.cookie) {
  const res = await call("GET", `/${group.id}`, { cookie });
  assert.equal(res.status, 200, res.text);
  return res.data.expenses;
}

// { You: 100, Rafi: 100 } in taka, to compare the shares quickly.
function sharesOf(group, expense) {
  const names = Object.fromEntries(Object.entries(group.ids).map(([name, id]) => [id, name]));
  return Object.fromEntries(expense.splits.map((s) => [names[s.memberId], s.amount / 100]));
}

function assertError(res, status, code, message) {
  assert.equal(res.status, status, res.text);
  assert.equal(res.data.error.code, code);
  assert.ok(res.data.error.message);
  if (message) assert.equal(res.data.error.message, message);
}

// Everything that can change in one group. Compare it before and after.
async function snapshot(group) {
  return JSON.stringify([
    (await Group.findById(group.id)).version,
    await Expense.find({ groupId: group.id }).sort({ _id: 1 }),
    await Activity.countDocuments({ groupId: group.id }),
  ]);
}

const findActivities = (group, type) => Activity.find({ groupId: group.id, type });

// ---------- The worked example from the plan ----------

test("worked example: five bills through the API give the balances of the plan", async () => {
  const everyone = ["You", "Rafi", "Sadia", "Tanvir", "Nusrat"];
  const group = await makeGroup(everyone);
  const bills = [
    ["Bus tickets", 6500, "You", everyone],
    ["Hotel, 2 nights", 12000, "Rafi", everyone],
    ["Boat ride", 1600, "Tanvir", ["You", "Rafi", "Sadia", "Tanvir"]],
    ["Seafood dinner", 4850, "Sadia", everyone],
    ["Breakfast", 1250, "You", everyone],
  ];
  for (const [title, amount, paidBy, names] of bills) {
    await add(group, {
      title,
      amount: taka(amount),
      payers: [{ memberId: group.ids[paidBy], amount: taka(amount) }],
      people: names.map((name) => ({ memberId: group.ids[name] })),
    });
  }

  const saved = await Expense.find({ groupId: group.id });
  assert.equal(sum(saved), taka(26200));
  assert.deepEqual(computeBalances(Object.values(group.ids), saved, []), {
    [group.ids.You]: taka(2430),
    [group.ids.Rafi]: taka(6680),
    [group.ids.Sadia]: taka(-470),
    [group.ids.Tanvir]: taka(-3720),
    [group.ids.Nusrat]: taka(-4920),
  });
});

// ---------- Adding and reading ----------

test("add a bill and read it back", async () => {
  const group = await makeGroup();
  const { You, Rafi, Sadia } = group.ids;
  const requestId = newId();
  const body = makeBill(group, { requestId, title: "  Sea   food ", note: " Very good \n fish " });
  const res = await post(group, body);
  assert.equal(res.status, 201, res.text);
  const { expense } = res.data;

  assert.deepEqual(expense, {
    id: expense.id,
    title: "Sea food", // the extra spaces are gone
    date: "2026-12-28",
    note: "Very good \n fish",
    amount: 30000,
    payers: [{ memberId: You, amount: 30000 }],
    splitType: "equal",
    splits: [You, Rafi, Sadia].map((memberId) => ({ memberId, amount: 10000, weight: 1 })),
    createdBy: You,
    version: 1,
    createdAt: expense.createdAt,
    canEdit: true,
  });

  const read = await call("GET", `/${group.id}`, { cookie: group.cookie });
  assert.deepEqual(read.data.expenses, [expense]);
  assert.equal(read.data.group.version, 2);
  assert.doesNotMatch(read.text + res.text, /requestId|splitSeed|deletedAt/);
  assert.ok(!(read.text + res.text).includes(requestId));

  const [activity, ...more] = await findActivities(group, "expense_added");
  assert.equal(more.length, 0);
  assert.equal(String(activity.actorMemberId), You);
  assert.equal(String(activity.targetId), expense.id);
  assert.equal(activity.after.title, "Sea food");
  assert.equal(sum(activity.after.splits), 30000);
});

test("the list: newest date first, then newest added first", async () => {
  const group = await makeGroup();
  await add(group, { title: "Old day", date: "2026-12-01" });
  await add(group, { title: "New day, first" });
  await add(group, { title: "New day, second" });
  await add(group, { title: "Middle", date: "2026-12-15" });
  const titles = (await readExpenses(group)).map((expense) => expense.title);
  assert.deepEqual(titles, ["New day, second", "New day, first", "Middle", "Old day"]);
});

test("the model refuses decimals", async () => {
  const group = await makeGroup();
  await add(group);
  for (const path of ["amount", "payers.0.amount", "splits.0.amount"]) {
    const expense = await Expense.findOne({ groupId: group.id });
    expense.set(path, 100.5);
    await assert.rejects(expense.save(), /whole poisha/);
  }
});

// ---------- Split types ----------

test("shares: a couple counts as 2", async () => {
  const group = await makeGroup();
  const { You, Rafi, Sadia } = group.ids;
  const expense = await add(group, {
    amount: taka(1000),
    splitType: "shares",
    people: [
      { memberId: You, weight: 2 },
      { memberId: Rafi, weight: 1 },
      { memberId: Sadia, weight: 1 },
    ],
  });
  assert.deepEqual(sharesOf(group, expense), { You: 500, Rafi: 250, Sadia: 250 });
  assert.deepEqual(expense.splits.map((split) => split.weight), [2, 1, 1]);
});

test("exact: everybody has their own amount", async () => {
  const group = await makeGroup();
  const { Rafi, Sadia } = group.ids;
  const expense = await add(group, {
    amount: taka(500),
    splitType: "exact",
    people: [{ memberId: Sadia, amount: 12050 }, { memberId: Rafi, amount: 37950 }],
  });
  assert.deepEqual(sharesOf(group, expense), { Rafi: 379.5, Sadia: 120.5 });
});

test("two payers, and a payer who is not in the split", async () => {
  const group = await makeGroup();
  const { You, Rafi, Sadia } = group.ids;
  await add(group, {
    amount: taka(500),
    payers: [{ memberId: You, amount: taka(200) }, { memberId: Sadia, amount: taka(300) }],
    people: [{ memberId: You }, { memberId: Rafi }],
  });
  const balances = computeBalances([You, Rafi, Sadia], await Expense.find({ groupId: group.id }), []);
  assert.deepEqual(balances, { [You]: taka(-50), [Rafi]: taka(-250), [Sadia]: taka(300) });
});

test("my treat, with one and with two payers: nobody owes anything", async () => {
  const group = await makeGroup();
  const { You, Rafi, Sadia } = group.ids;
  const payerLists = [
    [{ memberId: You, amount: taka(900) }],
    [{ memberId: You, amount: taka(600) }, { memberId: Rafi, amount: taka(300) }],
  ];
  for (const payers of payerLists) {
    const bill = makeBill(group, { amount: taka(900), splitType: "treat", payers });
    delete bill.people;
    const res = await post(group, bill);
    assert.equal(res.status, 201, res.text);
    assert.deepEqual(res.data.expense.splits, payers);
  }
  const balances = computeBalances([You, Rafi, Sadia], await Expense.find({ groupId: group.id }), []);
  assert.deepEqual(balances, { [You]: 0, [Rafi]: 0, [Sadia]: 0 });
});

test("100 taka between 3 people: another person gets the extra taka each time", async () => {
  // In every group the browser sends the people in another order.
  const orders = [["You", "Rafi", "Sadia"], ["Sadia", "Rafi", "You"], ["Rafi", "Sadia", "You"]];
  for (const order of orders) {
    const group = await makeGroup();
    const people = order.map((name) => ({ memberId: group.ids[name] }));
    const shares = [];
    for (let i = 0; i < 3; i += 1) {
      shares.push(sharesOf(group, await add(group, { amount: taka(100), people })));
    }
    assert.deepEqual(shares, [
      { You: 34, Rafi: 33, Sadia: 33 },
      { You: 33, Rafi: 34, Sadia: 33 },
      { You: 33, Rafi: 33, Sadia: 34 },
    ]);
  }
});

test("a deleted bill also counts for the next extra taka", async () => {
  const group = await makeGroup();
  const first = await add(group, { amount: taka(100) });
  await remove(group, first.id);
  const second = await add(group, { amount: taka(100) });
  assert.deepEqual(sharesOf(group, second), { You: 33, Rafi: 34, Sadia: 33 });
});

test("10.50 taka between 4 people", async () => {
  const group = await makeGroup(["You", "Rafi", "Sadia", "Tanvir"]);
  const expense = await add(group, { amount: 1050 });
  assert.deepEqual(expense.splits.map((split) => split.amount), [263, 263, 262, 262]);
});

test("shares that the browser calculated are ignored", async () => {
  const group = await makeGroup();
  const { You, Rafi, Sadia } = group.ids;
  const people = [
    { memberId: You, amount: 1, weight: 100 },
    { memberId: Rafi, amount: 29998, weight: 1 },
    { memberId: Sadia, amount: 1, weight: 1 },
  ];
  const splits = people;
  const equal = await add(group, { people, splits });
  assert.deepEqual(sharesOf(group, equal), { You: 100, Rafi: 100, Sadia: 100 });

  const sharesPeople = people.map((person) => ({ ...person, weight: 1 }));
  const shares = await add(group, { splitType: "shares", people: sharesPeople, splits });
  assert.deepEqual(sharesOf(group, shares), { You: 100, Rafi: 100, Sadia: 100 });

  const treat = await add(group, { splitType: "treat", people, splits });
  assert.deepEqual(sharesOf(group, treat), { You: 300 });

  // The server decides these too.
  const extra = { splitSeed: 2, version: 9, createdBy: Rafi, deletedAt: "2026-01-01" };
  const expense = await add(group, extra);
  assert.equal(expense.version, 1);
  assert.equal(expense.createdBy, You);
  const saved = await Expense.findById(expense.id);
  assert.equal(saved.splitSeed, 3);
  assert.equal(saved.deletedAt, null);
});

// ---------- Wrong input ----------

test("wrong totals: the message says how much", async () => {
  const group = await makeGroup();
  const { You, Rafi } = group.ids;
  const before = await snapshot(group);
  const cases = [
    [taka(250), "৳50 is missing."],
    [taka(300) + 50, "৳0.50 is too much."],
    [taka(300) - 1, "৳0.01 is missing."],
    [taka(100300), "৳1,00,000 is too much."],
  ];
  for (const [amount, message] of cases) {
    const payers = [{ memberId: You, amount }];
    const people = [{ memberId: Rafi, amount }];
    const wrongPayers = await post(group, makeBill(group, { payers }));
    assertError(wrongPayers, 400, "PAYERS_WRONG_TOTAL", message);
    const wrongSplit = await post(group, makeBill(group, { splitType: "exact", people }));
    assertError(wrongSplit, 400, "SPLIT_WRONG_TOTAL", message);
  }
  assert.equal(await snapshot(group), before);
});

test("bad input gives 400 for adding and for editing, and nothing changes", async () => {
  const group = await makeGroup();
  const { You, Rafi } = group.ids;
  const { id } = await add(group);
  const before = await snapshot(group);

  const badAmounts = [100.5, 0, -100, 1000000001, "100", { $gt: "" }, null];
  const badLists = [[], "Rafi", { $gt: "" }, [null], [{ memberId: { $gt: "" }, amount: 1, weight: 1 }]];
  const badChanges = [
    ...badAmounts.map((amount) => ({ amount, payers: [{ memberId: You, amount: 100 }] })),
    ...badAmounts.map((amount) => ({ payers: [{ memberId: You, amount }] })),
    ...badAmounts.map((amount) => ({ splitType: "exact", people: [{ memberId: You, amount }] })),
    ...[0, -1, 101, 1.5, "1", { $gt: "" }, undefined].map((weight) => ({
      splitType: "shares",
      people: [{ memberId: You, weight }],
    })),
    ...badLists.map((payers) => ({ payers })),
    ...badLists.map((people) => ({ people })),
    { people: Array.from({ length: 51 }, (_, i) => ({ memberId: `person ${i}` })) },
    { payers: [{ memberId: You, amount: 10000 }, { memberId: You, amount: 20000 }] },
    { people: [{ memberId: Rafi }, { memberId: You }, { memberId: Rafi }] },
    ...["", "   ", "a".repeat(61), { $gt: "" }, undefined].map((title) => ({ title })),
    ...["a".repeat(201), { $gt: "" }, null].map((note) => ({ note })),
    ...["2026-02-30", "2026-02-29", "28-12-2026", "2026-12-28T10:00:00Z", "", { $gt: "" }, undefined]
      .map((date) => ({ date })),
    ...["percent", { $gt: "" }, undefined].map((splitType) => ({ splitType })),
  ];
  for (const changes of badChanges) {
    const bill = makeBill(group, changes);
    // undefined in `changes` means: this field is missing.
    const answers = [await post(group, bill), await patch(group, id, { version: 1, ...bill })];
    for (const res of answers) {
      assert.equal(res.status, 400, `${JSON.stringify(changes)} ${res.text}`);
      assertError(res, 400, "INVALID_INPUT");
    }
  }

  for (const requestId of [undefined, "", "abc", 5, { $gt: "" }]) {
    assertError(await post(group, makeBill(group, { requestId })), 400, "INVALID_INPUT");
  }
  for (const version of [undefined, "1", 1.5, { $gt: "" }]) {
    assertError(await patch(group, id, { ...makeBill(group), version }), 400, "INVALID_INPUT");
  }
  for (const method of ["POST", "PATCH"]) {
    const path = method === "POST" ? `/${group.id}/expenses` : `/${group.id}/expenses/${id}`;
    assertError(await call(method, path, { cookie: group.cookie }), 400, "INVALID_INPUT");
  }
  assert.equal(await snapshot(group), before);
});

test("the biggest and the smallest amount, a leap day, and the longest texts work", async () => {
  const group = await makeGroup();
  const biggest = await add(group, { amount: 1000000000, title: "a".repeat(60), note: "b".repeat(200) });
  assert.equal(sum(biggest.splits), 1000000000);
  const smallest = await add(group, { amount: 1, date: "2028-02-29" });
  assert.equal(sum(smallest.splits), 1);
});

test("people who are not active members: PERSON_NOT_IN_GROUP", async () => {
  const group = await makeGroup(["You", "Rafi", "Sadia", "Tanvir"]);
  const otherGroup = await makeGroup();
  // A bill without Tanvir, because a bill with somebody who left can never change.
  const { id } = await add(group, { people: [{ memberId: group.ids.You }] });
  await Member.updateOne({ _id: group.ids.Tanvir }, { status: "left" });
  const before = await snapshot(group);

  for (const memberId of [otherGroup.ids.Rafi, group.ids.Tanvir, "abc", newId()]) {
    const badBills = [
      makeBill(group, { payers: [{ memberId, amount: taka(300) }], people: [{ memberId: group.ids.You }] }),
      ...["equal", "shares", "exact"].map((splitType) =>
        makeBill(group, { splitType, people: [{ memberId, weight: 1, amount: taka(300) }] }),
      ),
    ];
    for (const bill of badBills) {
      assertError(await post(group, bill), 400, "PERSON_NOT_IN_GROUP");
      assertError(await patch(group, id, { version: 1, ...bill }), 400, "PERSON_NOT_IN_GROUP");
    }
  }
  assert.equal(await snapshot(group), before);
});

// ---------- The same request again, and at the same time ----------

test("the same requestId twice: one bill, and the second answer has it too", async () => {
  const group = await makeGroup();
  const requestId = newId();
  const first = await post(group, makeBill(group, { requestId }));
  const before = await snapshot(group);
  const second = await post(group, makeBill(group, { requestId }));
  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.deepEqual(second.data, first.data);
  assert.equal(await snapshot(group), before);

  // In another group the same requestId is another bill.
  const otherGroup = await makeGroup();
  assert.equal((await post(otherGroup, makeBill(otherGroup, { requestId }))).status, 201);
});

test("the same requestId with a changed bill: ALREADY_SAVED with the saved bill", async () => {
  const group = await makeGroup();
  const { You, Rafi, Sadia } = group.ids;
  const all = [You, Rafi, Sadia];
  const message = "This bill was already saved before your last change.";
  const amount = taka(300);

  // For each split type: the people, and the same people with one change.
  const splits = {
    equal: [all.map((memberId) => ({ memberId })), [{ memberId: You }, { memberId: Rafi }]],
    shares: [
      all.map((memberId) => ({ memberId, weight: 1 })),
      all.map((memberId) => ({ memberId, weight: memberId === Rafi ? 2 : 1 })),
    ],
    exact: [
      [{ memberId: You, amount: taka(100) }, { memberId: Rafi, amount: taka(200) }],
      [{ memberId: You, amount: taka(200) }, { memberId: Rafi, amount: taka(100) }],
    ],
    treat: [undefined, undefined],
  };

  for (const [splitType, [people, otherPeople]] of Object.entries(splits)) {
    const payers = [{ memberId: You, amount: taka(100) }, { memberId: Rafi, amount: taka(200) }];
    const bill = makeBill(group, { requestId: newId(), splitType, people, payers });
    const first = await post(group, bill);
    assert.equal(first.status, 201, first.text);
    const before = await snapshot(group);

    // The same bill in another order, and with extra spaces, is still the same.
    const mixed = { ...bill, title: " Dinner ", payers: [...payers].reverse() };
    if (people) mixed.people = [...people].reverse();
    const again = await post(group, mixed);
    assert.equal(again.status, 200, again.text);
    assert.deepEqual(again.data, first.data);

    const changes = [
      { title: "Lunch" },
      { date: "2026-12-27" },
      { note: "New" },
      { payers: [{ memberId: You, amount }] },
      { payers: [{ memberId: You, amount: taka(200) }, { memberId: Rafi, amount: taka(100) }] },
      { payers: [{ memberId: Sadia, amount: taka(100) }, { memberId: Rafi, amount: taka(200) }] },
      splitType === "treat" ? { splitType: "equal", people: splits.equal[0] } : { splitType: "treat" },
    ];
    if (otherPeople) changes.push({ people: otherPeople });
    if (splitType === "equal") changes.push({ amount: taka(400), payers: [{ memberId: You, amount: taka(400) }] });
    for (const change of changes) {
      const res = await post(group, { ...bill, ...change });
      assertError(res, 409, "ALREADY_SAVED", message);
      assert.deepEqual(res.data.expense, first.data.expense);
      assert.doesNotMatch(res.text, /requestId|splitSeed/);
    }
    assert.equal(await snapshot(group), before);
  }

  // One more person is also a change, even when everybody in the saved bill is still in it.
  const bill = makeBill(group, { requestId: newId(), people: splits.equal[1] });
  assert.equal((await post(group, bill)).status, 201);
  assertError(await post(group, { ...bill, people: splits.equal[0] }), 409, "ALREADY_SAVED", message);
});

test("nextSplitSeed is the seed of the next bill, also after a delete", async () => {
  const group = await makeGroup();
  const readSeed = async () =>
    (await call("GET", `/${group.id}`, { cookie: group.cookie })).data.nextSplitSeed;
  assert.equal(await readSeed(), 0);
  for (let i = 0; i < 3; i += 1) {
    const { id } = await add(group);
    assert.equal((await Expense.findById(id)).splitSeed, i);
    if (i === 1) await remove(group, id);
    assert.equal(await readSeed(), i + 1);
  }
});

test("the same requestId 20 times at the same time: one bill, one activity", async () => {
  const group = await makeGroup();
  const bill = makeBill(group, { requestId: newId() });
  const answers = await Promise.all(Array.from({ length: 20 }, () => post(group, bill)));

  const statuses = answers.map((res) => res.status).sort();
  assert.deepEqual(statuses, [...Array(19).fill(200), 201]);
  assert.equal(new Set(answers.map((res) => res.data.expense.id)).size, 1);
  assert.equal(await Expense.countDocuments({ groupId: group.id }), 1);
  assert.equal((await findActivities(group, "expense_added")).length, 1);
  assert.equal((await Group.findById(group.id)).version, 2);
});

test("10 different bills at the same time: every bill has its own seed", async () => {
  const group = await makeGroup();
  await Promise.all(Array.from({ length: 10 }, () => add(group, { amount: taka(100) })));
  const saved = await Expense.find({ groupId: group.id });
  const seeds = saved.map((expense) => expense.splitSeed).sort((a, b) => a - b);
  assert.deepEqual(seeds, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal((await Group.findById(group.id)).version, 11);
});

test("two edits at the same time: one works, the other gets the newest bill", async () => {
  const group = await makeGroup();
  for (let round = 0; round < 5; round += 1) {
    const { id } = await add(group);
    const answers = await Promise.all(
      ["First", "Second"].map((title) => patch(group, id, { version: 1, ...makeBill(group, { title }) })),
    );
    const good = answers.find((res) => res.status === 200);
    const bad = answers.find((res) => res.status !== 200);
    const message = "Someone else changed this bill. Here is the newest version.";
    assertError(bad, 409, "EDIT_CONFLICT", message);
    assert.equal(good.data.expense.version, 2);
    assert.deepEqual(bad.data.expense, good.data.expense);
    assert.doesNotMatch(bad.text, /requestId|splitSeed/);
    assert.deepEqual((await readExpenses(group))[0], good.data.expense);
    assert.equal((await Activity.find({ targetId: id, type: "expense_changed" })).length, 1);
  }
});

// ---------- Editing ----------

test("an edit saves the whole bill, before and after", async () => {
  const group = await makeGroup();
  const { You, Rafi, Sadia } = group.ids;
  const old = await add(group);
  const changes = {
    title: "Lunch",
    date: "2026-12-27",
    note: "Rafi paid",
    amount: taka(500),
    payers: [{ memberId: Rafi, amount: taka(500) }],
    splitType: "exact",
    people: [{ memberId: Sadia, amount: taka(500) }],
  };
  const res = await patch(group, old.id, { version: 1, ...changes });
  assert.equal(res.status, 200, res.text);
  const { people, ...fields } = changes;
  const expected = { ...old, ...fields, splits: people, version: 2 };
  assert.deepEqual(res.data.expense, expected);
  assert.deepEqual(await readExpenses(group), [expected]);
  assert.equal((await Group.findById(group.id)).version, 3);

  const [activity, ...more] = await findActivities(group, "expense_changed");
  assert.equal(more.length, 0);
  assert.equal(String(activity.actorMemberId), You);
  const { before, after } = JSON.parse(JSON.stringify(activity));
  const pick = ({ title, date, note, amount, payers, splitType, splits }) =>
    ({ title, date, note, amount, payers, splitType, splits });
  assert.deepEqual(before, pick(old));
  assert.deepEqual(after, pick(expected));

  // My screen is old now, so another change is a conflict.
  const newChanges = { version: 1, ...changes, title: "Dinner" };
  assertError(await patch(group, old.id, newChanges), 409, "EDIT_CONFLICT");
});

test("changing only the title does not move the extra taka", async () => {
  const group = await makeGroup();
  await add(group);
  const second = await add(group, { amount: taka(100) });
  await add(group);
  const bill = makeBill(group, { amount: taka(100), title: "New title" });
  const res = await patch(group, second.id, { version: 1, ...bill });
  assert.deepEqual(sharesOf(group, second), { You: 33, Rafi: 34, Sadia: 33 });
  assert.deepEqual(res.data.expense.splits, second.splits);
});

test("the same edit again: 200, also with an old version, and nothing changes", async () => {
  const group = await makeGroup();
  const { You, Rafi } = group.ids;
  const everybody = Object.values(group.ids);
  const splits = {
    equal: [{ memberId: You }, { memberId: Rafi }],
    shares: everybody.map((memberId) => ({ memberId, weight: 2 })),
    exact: [{ memberId: You, amount: taka(100) }, { memberId: Rafi, amount: taka(200) }],
    treat: undefined,
  };
  for (const [splitType, people] of Object.entries(splits)) {
    const { id } = await add(group);
    const payers = [{ memberId: You, amount: taka(100) }, { memberId: Rafi, amount: taka(200) }];
    const edit = { version: 1, ...makeBill(group, { title: "Lunch", payers, splitType, people }) };
    const first = await patch(group, id, edit);
    assert.equal(first.data.expense.version, 2, first.text);
    const before = await snapshot(group);

    const again = await patch(group, id, edit); // the version in it is old now
    assert.equal(again.status, 200, again.text);
    assert.deepEqual(again.data, first.data);
    assert.equal(await snapshot(group), before);

    // One small difference, and it is a conflict again.
    assertError(await patch(group, id, { ...edit, note: "x" }), 409, "EDIT_CONFLICT");
    assert.equal(await snapshot(group), before);
  }
});

test("the same edit 10 times at the same time: one new version, one line in the history", async () => {
  const group = await makeGroup();
  const { id } = await add(group);
  const edit = { version: 1, ...makeBill(group, { title: "Lunch" }) };
  const answers = await Promise.all(Array.from({ length: 10 }, () => patch(group, id, edit)));
  for (const res of answers) {
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.expense.version, 2);
  }
  assert.equal((await Activity.find({ targetId: id, type: "expense_changed" })).length, 1);
});

// ---------- The page of one bill ----------

const readOne = (group, id, cookie = group.cookie) =>
  call("GET", `/${group.id}/expenses/${id}`, { cookie });

test("one bill with its history, newest first", async () => {
  const group = await makeGroup();
  const { You, Rafi } = group.ids;
  const rafi = await joinAs(group, "Rafi");
  await add(group); // another bill, so the splitSeed below is 1
  const added = await add(group, { note: "Yum" }, rafi);
  const edited = await patch(group, added.id, { version: 1, ...makeBill(group, { title: "Lunch" }) });
  await remove(group, added.id, rafi);
  await restore(group, added.id);

  const res = await readOne(group, added.id);
  assert.equal(res.status, 200, res.text);
  const { history, ...page } = res.data;
  const groupPage = (await call("GET", `/${group.id}`, { cookie: group.cookie })).data;
  assert.deepEqual(page, {
    group: groupPage.group,
    myMemberId: You,
    members: groupPage.members,
    formerMembers: [],
    mergedMembers: [],
    expense: { ...edited.data.expense, splitSeed: 1, deletedAt: null, canRestore: false },
  });

  const lines = history.map((line) => [line.type, line.actorMemberId]);
  assert.deepEqual(lines, [
    ["expense_restored", You],
    ["expense_deleted", Rafi],
    ["expense_changed", You],
    ["expense_added", Rafi],
  ]);
  // Only a change has the old and the new values.
  const pick = ({ title, date, note, amount, payers, splitType, splits }) =>
    ({ title, date, note, amount, payers, splitType, splits });
  for (const { id, type, actorMemberId, createdAt, ...rest } of history) {
    assert.ok(id && actorMemberId && !Number.isNaN(Date.parse(createdAt)));
    const change = { before: pick(added), after: pick(edited.data.expense) };
    assert.deepEqual(rest, type === "expense_changed" ? change : {});
  }
  const secrets = new RegExp(`requestId|inviteToken|userId|email|${group.user._id}`);
  assert.doesNotMatch(res.text, secrets);
});

test("one bill: who may edit and restore, also deleted, closed, and after 30 days", async () => {
  const group = await makeGroup(["You", "Rafi", "Sadia"]);
  const rafi = await joinAs(group, "Rafi"); // only in the split
  const { id } = await add(group);
  // [canEdit, canRestore] for me and for Rafi
  const flags = async () => {
    const answers = [await readOne(group, id), await readOne(group, id, rafi)];
    return answers.map(({ data }) => [data.expense.canEdit, data.expense.canRestore]);
  };
  const nothing = [false, false];
  assert.deepEqual(await flags(), [[true, false], nothing]);

  const deleted = await remove(group, id);
  assert.equal(deleted.data.expense.canEdit, false);
  assert.deepEqual(await flags(), [[false, true], nothing]);
  const { expense } = (await readOne(group, id)).data;
  assert.equal(expense.deletedAt, (await Expense.findById(id)).deletedAt.toISOString());

  await Group.updateOne({ _id: group.id }, { status: "closed" });
  assert.deepEqual(await flags(), [nothing, nothing]);
  await Group.updateOne({ _id: group.id }, { status: "active" });

  const day = 24 * 60 * 60 * 1000;
  for (const [age, isInTime] of [[30 * day - 60000, true], [30 * day + 60000, false]]) {
    await Expense.updateOne({ _id: id }, { deletedAt: new Date(Date.now() - age) });
    assert.deepEqual(await flags(), [[false, isInTime], nothing]);
    const { data } = await call("GET", `/${group.id}`, { cookie: group.cookie });
    assert.equal(data.deletedExpenses.length, isInTime ? 1 : 0);
  }
});

test("one bill: not for strangers, and not through another group", async () => {
  const group = await makeGroup();
  const otherGroup = await makeGroup();
  const { id } = await add(group);
  const stranger = await signInTestUser();
  assertError(await readOne(group, id, stranger.cookie), 404, "GROUP_NOT_FOUND");
  assertError(await readOne(group, id, null), 401, "NOT_SIGNED_IN");
  assertError(await readOne(otherGroup, id), 404, "EXPENSE_NOT_FOUND");
  assertError(await readOne(group, "abc"), 404, "EXPENSE_NOT_FOUND");
  assertError(await readOne(group, group.id), 404, "EXPENSE_NOT_FOUND");
});

test("the group page gets the deleted bills, newest deleted first", async () => {
  const group = await makeGroup();
  const otherGroup = await makeGroup();
  await remove(otherGroup, (await add(otherGroup)).id);
  const readDeleted = async () =>
    (await call("GET", `/${group.id}`, { cookie: group.cookie })).data.deletedExpenses;

  const first = await add(group, { title: "First" });
  const second = await add(group, { title: "Second" });
  await add(group, { title: "Not deleted" });
  assert.deepEqual(await readDeleted(), []);
  await remove(group, second.id);
  await remove(group, first.id);

  const [newest, older, ...more] = await readDeleted();
  assert.equal(more.length, 0);
  const deletedAt = (await Expense.findById(first.id)).deletedAt.toISOString();
  assert.deepEqual(newest, { id: first.id, title: "First", amount: taka(300), deletedAt });
  assert.equal(older.id, second.id);

  await restore(group, first.id);
  assert.deepEqual((await readDeleted()).map(({ id }) => id), [second.id]);
});

// ---------- Who can do what (section 7.9) ----------

test("who can add, edit, delete and restore", async () => {
  const group = await makeGroup(["You", "Rafi", "Sadia", "Tanvir"]); // You = the owner
  const { Rafi, Sadia } = group.ids;
  const cookies = {
    owner: group.cookie,
    added: await joinAs(group, "Rafi"),
    paid: await joinAs(group, "Sadia"),
    onlyInSplit: await joinAs(group, "Tanvir"),
  };
  // Rafi adds a bill that Sadia paid. Tanvir is only in the split.
  const payers = [{ memberId: Sadia, amount: taka(300) }];
  const { id, createdBy } = await add(group, { payers }, cookies.added);
  assert.equal(createdBy, Rafi);

  let version = 1;
  for (const who of ["owner", "added", "paid"]) {
    const cookie = cookies[who];
    assert.equal((await readExpenses(group, cookie))[0].canEdit, true);
    const edited = await patch(group, id, { version, ...makeBill(group, { payers, title: who }) }, cookie);
    assert.equal(edited.status, 200, `${who}: ${edited.text}`);
    version += 1;
    assert.equal((await remove(group, id, cookie)).status, 200, who);
    assert.equal((await restore(group, id, cookie)).status, 200, who);
  }

  const other = cookies.onlyInSplit;
  assert.equal((await readExpenses(group, other))[0].canEdit, false);
  // Tanvir cannot become a payer with the same edit.
  const trick = makeBill(group, { payers: [{ memberId: group.ids.Tanvir, amount: taka(300) }] });
  const before = await snapshot(group);
  assertError(await patch(group, id, { version, ...trick }, other), 403, "NOT_ALLOWED");
  assertError(await remove(group, id, other), 403, "NOT_ALLOWED");
  assertError(await restore(group, id, other), 403, "NOT_ALLOWED");
  assert.equal(await snapshot(group), before);

  // After Sadia is not a payer any more, she cannot change the bill.
  const byOwner = await patch(group, id, { version, ...makeBill(group) });
  assert.equal(byOwner.status, 200);
  assertError(await remove(group, id, cookies.paid), 403, "NOT_ALLOWED");
});

test("strangers, signed out and a wrong Origin", async () => {
  const group = await makeGroup();
  const stranger = await signInTestUser();
  const { id } = await add(group);
  const before = await snapshot(group);
  const requests = [
    ["POST", `/${group.id}/expenses`, { requestId: newId(), ...makeBill(group) }],
    ["PATCH", `/${group.id}/expenses/${id}`, { version: 1, ...makeBill(group) }],
    ["DELETE", `/${group.id}/expenses/${id}`],
    ["POST", `/${group.id}/expenses/${id}/restore`],
  ];
  for (const [method, path, body] of requests) {
    assertError(await call(method, path, { cookie: stranger.cookie, body }), 404, "GROUP_NOT_FOUND");
    assertError(await call(method, path, { body }), 401, "NOT_SIGNED_IN");
    const headers = { Origin: "https://evil.example" };
    assertError(await call(method, path, { cookie: group.cookie, body, headers }), 403, "BAD_ORIGIN");
  }
  assert.equal(await snapshot(group), before);
});

test("a bill of another group, a wrong id, and editing a deleted bill: EXPENSE_NOT_FOUND", async () => {
  const group = await makeGroup();
  const otherGroup = await makeGroup();
  const other = await add(otherGroup);
  const deleted = await add(group);
  await remove(group, deleted.id);
  const before = [await snapshot(group), await snapshot(otherGroup)];

  const edit = { version: 1, ...makeBill(group) };
  for (const id of [other.id, "abc", group.id]) {
    assertError(await patch(group, id, edit), 404, "EXPENSE_NOT_FOUND");
    assertError(await remove(group, id), 404, "EXPENSE_NOT_FOUND");
    assertError(await restore(group, id), 404, "EXPENSE_NOT_FOUND");
  }
  assertError(await patch(group, deleted.id, edit), 404, "EXPENSE_NOT_FOUND");
  assert.deepEqual([await snapshot(group), await snapshot(otherGroup)], before);
});

// ---------- Deleting and restoring ----------

test("delete and restore, twice each", async () => {
  const group = await makeGroup();
  const expense = await add(group);

  assert.equal((await remove(group, expense.id)).status, 200);
  assert.deepEqual(await readExpenses(group), []);
  const afterDelete = await snapshot(group);
  assert.equal((await remove(group, expense.id)).status, 200);
  assert.equal(await snapshot(group), afterDelete);

  assert.equal((await restore(group, expense.id)).status, 200);
  assert.deepEqual(await readExpenses(group), [expense]); // the same as before
  const afterRestore = await snapshot(group);
  assert.equal((await restore(group, expense.id)).status, 200);
  assert.equal(await snapshot(group), afterRestore);

  assert.equal((await findActivities(group, "expense_deleted")).length, 1);
  assert.equal((await findActivities(group, "expense_restored")).length, 1);
  assert.equal((await Group.findById(group.id)).version, 4); // add, delete, restore
});

test("restoring works for 30 days, and then it is TOO_LATE", async () => {
  const group = await makeGroup();
  const { id } = await add(group);
  await remove(group, id);
  const days30 = 30 * 24 * 60 * 60 * 1000;
  const minute = 60 * 1000;

  await Expense.updateOne({ _id: id }, { deletedAt: new Date(Date.now() - days30 - minute) });
  const before = await snapshot(group);
  assertError(await restore(group, id), 409, "TOO_LATE");
  assert.equal(await snapshot(group), before);

  await Expense.updateOne({ _id: id }, { deletedAt: new Date(Date.now() - days30 + minute) });
  assert.equal((await restore(group, id)).status, 200);
});

// ---------- A closed group, and when saving fails ----------

test("a closed group: we can read the bills, but not change them", async () => {
  const group = await makeGroup();
  const requestId = newId();
  const { id } = (await post(group, makeBill(group, { requestId }))).data.expense;
  const deleted = await add(group);
  await remove(group, deleted.id);
  await Group.updateOne({ _id: group.id }, { status: "closed" });
  const before = await snapshot(group);

  assertError(await post(group, makeBill(group)), 409, "GROUP_CLOSED");
  const edit = { version: 1, ...makeBill(group, { title: "New" }) };
  assertError(await patch(group, id, edit), 409, "GROUP_CLOSED");
  assertError(await remove(group, id), 409, "GROUP_CLOSED");
  assertError(await restore(group, deleted.id), 409, "GROUP_CLOSED");
  // The bill was saved before the group closed, and only the answer got lost.
  assert.equal((await post(group, makeBill(group, { requestId }))).status, 200);
  assert.equal(await snapshot(group), before);

  const [expense] = await readExpenses(group);
  assert.equal(expense.id, id);
  assert.equal(expense.canEdit, false);
});

test("saving fails in the middle: nothing changes", async (t) => {
  const group = await makeGroup();
  const { id } = await add(group);
  const deleted = await add(group);
  await remove(group, deleted.id);
  const before = await snapshot(group);

  const actions = [
    () => post(group, makeBill(group)),
    () => patch(group, id, { version: 1, ...makeBill(group, { title: "New" }) }),
    () => remove(group, id),
    () => restore(group, deleted.id),
  ];
  for (const action of actions) {
    t.mock.method(console, "error", () => {}); // keep the test output clean
    // The activity is the last step of every change.
    t.mock.method(Activity, "create").mock.mockImplementationOnce(async () => {
      throw new Error("the database stopped");
    });
    assertError(await action(), 500, "SERVER_ERROR");
    t.mock.restoreAll();
    assert.equal(await snapshot(group), before);
  }
});

// ---------- 500 random bills ----------

const random = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

// Cut `total` into `count` random parts of at least 1.
function randomParts(total, count) {
  const parts = Array(count).fill(1);
  let left = total - count;
  for (let i = 0; i < count - 1; i += 1) {
    const part = random(0, left);
    parts[i] += part;
    left -= part;
  }
  parts[count - 1] += left;
  return parts;
}

function randomBill(memberIds) {
  const pickSome = () => {
    const mixed = [...memberIds].sort(() => Math.random() - 0.5);
    return mixed.slice(0, random(1, mixed.length));
  };
  // Half of the bills are in whole taka.
  const amount = Math.random() < 0.5 ? taka(random(1, 100000)) : random(50, 10000000);
  const withAmounts = (ids) => {
    const parts = randomParts(amount, ids.length);
    return ids.map((memberId, i) => ({ memberId, amount: parts[i] }));
  };
  const splitType = ["equal", "shares", "exact", "treat"][random(0, 3)];
  const people =
    splitType === "exact"
      ? withAmounts(pickSome())
      : pickSome().map((memberId) => ({ memberId, weight: random(1, 100) }));
  const payers = withAmounts(pickSome());
  return { requestId: newId(), title: "Random", date: "2026-12-28", note: "", amount, payers, splitType, people };
}

test("500 random bills: payers and splits always add up to the amount", async () => {
  // 10 groups at the same time, 50 bills in each.
  await Promise.all(
    Array.from({ length: 10 }, async () => {
      const { user } = await signInTestUser();
      const people = Array.from({ length: random(1, 11) }, (_, i) => `Friend ${i}`);
      const { group, me } = await createGroup(user, { name: "Random", myName: "Me", people });
      const members = await Member.find({ groupId: group._id });
      const memberIds = members.map((member) => member.id);
      for (let i = 0; i < 50; i += 1) await addExpense(group, me, randomBill(memberIds));

      const saved = await Expense.find({ groupId: group._id });
      assert.equal(saved.length, 50);
      for (const expense of saved) {
        assert.equal(sum(expense.payers), expense.amount, JSON.stringify(expense));
        assert.equal(sum(expense.splits), expense.amount, JSON.stringify(expense));
      }
      const balances = Object.values(computeBalances(memberIds, saved, []));
      assert.equal(balances.reduce((total, balance) => total + balance, 0), 0);
    }),
  );
});

// ---------- Groups: the same request again ----------

test("the same group requestId twice makes one group", async () => {
  const { cookie } = await signInTestUser();
  const body = { requestId: newId(), name: "Trip", myName: "Nusrat", people: ["Rafi"] };
  const first = await call("POST", "", { cookie, body });
  const second = await call("POST", "", { cookie, body });
  assert.equal(first.status, 201, first.text);
  assert.equal(second.status, 200, second.text);
  assert.deepEqual(second.data, first.data);
  assert.ok(!first.text.includes(body.requestId));

  // Another user can use the same requestId. They must never get my group.
  const other = await signInTestUser();
  const third = await call("POST", "", { cookie: other.cookie, body });
  assert.equal(third.status, 201);
  assert.notEqual(third.data.group.id, first.data.group.id);
  const fourth = await call("POST", "", { cookie: other.cookie, body });
  assert.equal(fourth.status, 200, fourth.text);
  assert.deepEqual(fourth.data, third.data);
});

test("the same group requestId 10 times at the same time makes one group", async () => {
  for (let round = 0; round < 5; round += 1) {
    const { user, cookie } = await signInTestUser();
    const body = { requestId: newId(), name: "Trip", myName: "Nusrat", people: ["Rafi"] };
    const answers = await Promise.all(
      Array.from({ length: 10 }, () => call("POST", "", { cookie, body })),
    );
    const statuses = answers.map((res) => res.status).sort();
    assert.deepEqual(statuses, [...Array(9).fill(200), 201]);
    assert.equal(new Set(answers.map((res) => res.data.group.id)).size, 1);
    assert.equal(await Member.countDocuments({ userId: user._id }), 1);
  }
});

test("groups without a requestId are never the same, and a wrong requestId gives 400", async () => {
  const { cookie } = await signInTestUser();
  const body = { name: "Trip", myName: "Nusrat", people: [] };
  const first = await call("POST", "", { cookie, body });
  const second = await call("POST", "", { cookie, body });
  assert.equal(second.status, 201);
  assert.notEqual(second.data.group.id, first.data.group.id);
  for (const requestId of ["abc", "", null, { $gt: "" }]) {
    assertError(await call("POST", "", { cookie, body: { ...body, requestId } }), 400, "INVALID_INPUT");
  }
});
