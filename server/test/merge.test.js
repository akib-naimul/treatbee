const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const { startTestServer, signInTestUser, WEB_URL } = require("../testHelpers/startTestServer");
const Activity = require("../src/models/Activity");
const Expense = require("../src/models/Expense");
const Group = require("../src/models/Group");
const Member = require("../src/models/Member");
const RateLimit = require("../src/models/RateLimit");
const Settlement = require("../src/models/Settlement");
const { splitAmount } = require("../src/lib/money");

const testServer = startTestServer();

// ---------- Small helpers ----------

const newId = () => crypto.randomUUID();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sumOf = (rows) => rows.reduce((sum, row) => sum + row.amount, 0);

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

// Naimul is the owner. "Tanvir" and "Tanvir R" are the same person, and nobody else has joined.
async function makeGroup(names = ["Rafi", "Tanvir", "Sadia", "Tanvir R"], owner = null) {
  const { cookie } = owner || (await signInTestUser());
  const body = { name: "Trip", myName: "Naimul", people: names };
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

const rowsOf = (group, amounts) =>
  Object.entries(amounts).map(([name, amount]) => ({ memberId: group.ids[name], amount }));

// `paid` is { name: amount }. `people` is a list of names, or { name: weight or amount }.
function billBody(group, paid, splitType, people) {
  const payers = rowsOf(group, paid);
  const field = splitType === "shares" ? "weight" : "amount";
  const list = Array.isArray(people)
    ? people.map((name) => ({ memberId: group.ids[name] }))
    : Object.entries(people || {}).map(([name, value]) => ({
        memberId: group.ids[name],
        [field]: value,
      }));
  return {
    requestId: newId(),
    title: "Dinner",
    date: "2026-12-28",
    note: "",
    amount: sumOf(payers),
    payers,
    splitType,
    ...(splitType !== "treat" && { people: list }),
  };
}

const addBill = async (group, paid, splitType, people, cookie = group.cookie) =>
  (await must("POST", `${group.path}/expenses`, cookie, billBody(group, paid, splitType, people)))
    .expense;

const paymentBody = (group, from, to, amount) => ({
  requestId: newId(),
  from: group.ids[from],
  to: group.ids[to],
  amount,
  method: "cash",
  paidOn: "2026-12-29",
  note: "",
});
const addPayment = async (group, from, to, amount, cookie = group.cookie) =>
  (await must("POST", `${group.path}/settlements`, cookie, paymentBody(group, from, to, amount)))
    .payment;
const answer = (group, payment, action, cookie = group.cookie) =>
  must("POST", `${group.path}/settlements/${payment.id}/${action}`, cookie);

// Names or ids.
const merge = (group, keep, old, cookie = group.cookie) =>
  call("POST", `${group.path}/members/merge`, {
    cookie,
    body: { keepId: group.ids[keep] || keep, removeId: group.ids[old] || old },
  });
async function mustMerge(group, keep = "Tanvir", old = "Tanvir R", cookie = group.cookie) {
  const res = await merge(group, keep, old, cookie);
  assert.equal(res.status, 200, res.text);
  return res.data;
}

const readGroup = (group, cookie = group.cookie) => must("GET", group.path, cookie);
const savedBill = (bill) => Expense.findById(bill.id).lean();
const savedPayment = (payment) => Settlement.findById(payment.id).lean();
const memberOf = (group, name) => Member.findById(group.ids[name]).lean();

// [{ memberId, amount, weight }] -> [["Rafi", 300, 1]], so a test is easy to read.
function named(group, rows) {
  const nameOf = (id) => Object.keys(group.ids).find((name) => group.ids[name] === String(id));
  return rows.map(({ memberId, amount, weight }) =>
    weight === undefined ? [nameOf(memberId), amount] : [nameOf(memberId), amount, weight],
  );
}

// { name: balance } of everybody, calculated here from the database, in another way than the server.
async function balancesOf(group) {
  const balances = Object.fromEntries(Object.values(group.ids).map((id) => [id, 0]));
  for (const bill of await Expense.find({ groupId: group.id, deletedAt: null }).lean()) {
    assert.equal(sumOf(bill.payers), bill.amount);
    assert.equal(sumOf(bill.splits), bill.amount);
    for (const { memberId, amount } of bill.payers) balances[memberId] += amount;
    for (const { memberId, amount } of bill.splits) balances[memberId] -= amount;
  }
  const counts = { groupId: group.id, status: { $in: ["pending", "confirmed"] } };
  for (const { from, to, amount } of await Settlement.find(counts).lean()) {
    balances[from] += amount;
    balances[to] -= amount;
  }
  return Object.fromEntries(Object.entries(group.ids).map(([name, id]) => [name, balances[id]]));
}

// Merge, and check the most important rule: one person has both balances, and nobody else changes.
async function mergeAndCheck(group, keep = "Tanvir", old = "Tanvir R", cookie = group.cookie) {
  const before = await balancesOf(group);
  await mustMerge(group, keep, old, cookie);
  const after = await balancesOf(group);
  assert.deepEqual(after, { ...before, [keep]: before[keep] + before[old], [old]: 0 });
}

// Everything in the database that belongs to one group, as text.
async function everything(group) {
  const found = await Promise.all([
    Group.find({ _id: group.id }).lean(),
    ...[Member, Expense, Settlement, Activity].map((Model) =>
      Model.find({ groupId: group.id }).sort({ _id: 1 }).lean(),
    ),
  ]);
  return JSON.stringify(found);
}

async function changesNothing(group, run) {
  const before = await everything(group);
  await run();
  assert.equal(await everything(group), before);
}

// What must always be true in a group with merged people.
async function checkRules(group, cookie = group.cookie) {
  const [data, members, saved, bills, payments] = await Promise.all([
    readGroup(group, cookie),
    Member.find({ groupId: group.id }).lean(),
    Group.findById(group.id).lean(),
    Expense.find({ groupId: group.id }).lean(), // also deleted ones
    Settlement.find({ groupId: group.id }).lean(),
  ]);
  assert.equal(sumOf(data.balances), 0);
  const merged = members.filter(({ status }) => status === "merged");
  for (const person of merged) {
    const id = String(person._id);
    const inBill = ({ payers, splits, createdBy }) =>
      [createdBy, ...[...payers, ...splits].map((row) => row.memberId)].map(String).includes(id);
    assert.ok(!bills.some(inBill), "a merged person is in no bill");
    const open = payments.filter(({ status }) => ["pending", "confirmed"].includes(status));
    const inPayment = (payment) =>
      [payment.from, payment.to, payment.recordedBy, payment.confirmedBy].map(String).includes(id);
    assert.ok(!open.some(inPayment), "a merged person is in no open payment");
    assert.equal(person.userId, null);
    const stayed = members.find(({ _id }) => _id.equals(person.mergedInto));
    assert.notEqual(stayed.status, "merged", "one step always finds the person who stayed");
  }
  for (const person of members.filter(({ status }) => status === "left")) {
    assert.equal(data.balances.find((row) => row.memberId === String(person._id)).amount, 0);
  }
  const owner = members.find((member) => member._id.equals(saved.ownerMemberId));
  assert.ok(owner.status === "active" && owner.userId, "the owner is here and has joined");
  return data;
}

// ---------- Bills ----------

test("a bill with only the old person: another id, and nothing else", async () => {
  const group = await makeGroup();
  const people = ["Rafi", "Sadia", "Tanvir R"];
  const bills = {
    equal: await addBill(group, { "Tanvir R": 1000 }, "equal", people),
    shares: await addBill(group, { Rafi: 1001 }, "shares", { Rafi: 1, Sadia: 2, "Tanvir R": 4 }),
    exact: await addBill(group, { Sadia: 900 }, "exact", { Rafi: 1, "Tanvir R": 899 }),
    treat: await addBill(group, { "Tanvir R": 700, Rafi: 300 }, "treat"),
  };
  const before = {};
  for (const type of Object.keys(bills)) before[type] = await savedBill(bills[type]);
  await mergeAndCheck(group);

  const newName = (rows) => named(group, rows).map((row) => row.map((v) => (v === "Tanvir R" ? "Tanvir" : v)));
  for (const type of Object.keys(bills)) {
    const bill = await savedBill(bills[type]);
    assert.equal(bill.splitType, type);
    assert.deepEqual(named(group, bill.payers), newName(before[type].payers));
    assert.deepEqual(named(group, bill.splits), newName(before[type].splits)); // also the weights
    assert.equal(bill.version, 2);
    for (const field of ["title", "date", "note", "amount", "splitSeed", "requestId"]) {
      assert.equal(bill[field], before[type][field]);
    }
  }
});

test("both in the shares: both amounts together, and the split is exact", async () => {
  const group = await makeGroup();
  const all = ["Naimul", "Rafi", "Tanvir", "Sadia", "Tanvir R"];
  // 1001 poisha for 5 people: somebody gets one poisha more.
  const equal = await addBill(group, { Rafi: 1001 }, "equal", all);
  const weights = { Rafi: 3, Tanvir: 2, "Tanvir R": 1, Sadia: 1 };
  const shares = await addBill(group, { Sadia: 999 }, "shares", weights);
  const exact = await addBill(group, { Rafi: 500 }, "exact", { Tanvir: 120, Sadia: 300, "Tanvir R": 80 });
  const only = await addBill(group, { Rafi: 500 }, "equal", ["Tanvir", "Tanvir R"]);
  const before = {};
  for (const bill of [equal, shares, exact, only]) before[bill.id] = (await savedBill(bill)).splits;
  await mergeAndCheck(group);

  for (const bill of [equal, shares, exact, only]) {
    const saved = await savedBill(bill);
    assert.equal(saved.splitType, "exact");
    assert.equal(saved.version, 2);
    const old = Object.fromEntries(named(group, before[bill.id]));
    const expected = Object.entries({ ...old, Tanvir: old.Tanvir + old["Tanvir R"] });
    assert.deepEqual(named(group, saved.splits), expected.filter(([name]) => name !== "Tanvir R"));
    assert.ok(saved.splits.every((row) => !("weight" in row)));
  }
});

test("both in the shares: no rows with 0 stay, but rows with 0 alone do not matter", async () => {
  const group = await makeGroup(["Rafi", "Tanvir", "Tanvir R"]);
  // 1 poisha for 4 people: three of them have 0.
  const everybody = ["Naimul", "Rafi", "Tanvir", "Tanvir R"];
  const bills = [];
  for (let i = 0; i < 4; i++) bills.push(await addBill(group, { Rafi: 1 }, "equal", everybody));
  const alone = await addBill(group, { Rafi: 1 }, "equal", ["Naimul", "Rafi", "Tanvir R"]);
  await mergeAndCheck(group);
  const winners = [];
  for (const bill of bills) {
    const saved = await savedBill(bill);
    assert.equal(saved.splits.length, 1);
    assert.equal(saved.splits[0].amount, 1);
    winners.push(named(group, saved.splits)[0][0]);
  }
  assert.deepEqual(winners.sort(), ["Naimul", "Rafi", "Tanvir", "Tanvir"]);
  const saved = await savedBill(alone);
  assert.equal(saved.splitType, "equal");
  assert.equal(saved.splits.length, 3); // only the id changed
});

test("both paid: the amounts together, and a treat stays a treat", async () => {
  const group = await makeGroup();
  const paid = { Tanvir: 300, Rafi: 100, "Tanvir R": 250 };
  const equal = await addBill(group, paid, "equal", ["Rafi", "Sadia"]);
  const treat = await addBill(group, paid, "treat");
  const own = await addBill(group, { Tanvir: 30, "Tanvir R": 70 }, "treat");
  const mixed = await addBill(group, { "Tanvir R": 90 }, "equal", ["Tanvir", "Rafi", "Sadia"]);
  await mergeAndCheck(group);

  const together = [["Tanvir", 550], ["Rafi", 100]];
  const byName = (rows) => [...rows].sort((a, b) => b[1] - a[1]);
  const savedEqual = await savedBill(equal);
  assert.deepEqual(byName(named(group, savedEqual.payers)), together);
  assert.equal(savedEqual.splitType, "equal"); // the shares had none of the two
  assert.deepEqual(named(group, savedEqual.splits), [["Rafi", 325, 1], ["Sadia", 325, 1]]);
  const savedTreat = await savedBill(treat);
  assert.equal(savedTreat.splitType, "treat");
  assert.deepEqual(byName(named(group, savedTreat.payers)), together);
  assert.deepEqual(savedTreat.splits, savedTreat.payers);
  assert.deepEqual(named(group, (await savedBill(own)).splits), [["Tanvir", 100]]);
  // One paid, the other one is in the shares: these are two different lists.
  const savedMixed = await savedBill(mixed);
  assert.equal(savedMixed.splitType, "equal");
  assert.deepEqual(named(group, savedMixed.payers), [["Tanvir", 90]]);
});

test("a deleted bill changes too, and can be restored after that", async () => {
  const group = await makeGroup();
  const bill = await addBill(group, { "Tanvir R": 900 }, "equal", ["Rafi", "Tanvir", "Tanvir R"]);
  await must("DELETE", `${group.path}/expenses/${bill.id}`, group.cookie);
  await mergeAndCheck(group);
  const saved = await savedBill(bill);
  assert.ok(saved.deletedAt);
  assert.equal(saved.splitType, "exact");

  await must("POST", `${group.path}/expenses/${bill.id}/restore`, group.cookie);
  const balances = await balancesOf(group);
  assert.equal(balances.Tanvir, 300);
  assert.equal(balances.Rafi, -300);
  await checkRules(group);
  // A bill that was restored before the merge works the same.
  await must("DELETE", `${group.path}/expenses/${bill.id}`, group.cookie);
  await must("POST", `${group.path}/expenses/${bill.id}/restore`, group.cookie);
  await checkRules(group);
});

test("only the bills of the old person change, and an open edit page gets a conflict", async () => {
  const group = await makeGroup();
  const tanvir = await join(group, "Tanvir R");
  const other = await addBill(group, { Rafi: 900 }, "equal", ["Rafi", "Tanvir"]);
  const added = await addBill(group, { Rafi: 900 }, "equal", ["Rafi", "Sadia"], tanvir);
  const bill = await addBill(group, { Rafi: 900 }, "equal", ["Rafi", "Tanvir R"]);
  const untouched = JSON.stringify(await savedBill(other));
  await mergeAndCheck(group);

  assert.equal(JSON.stringify(await savedBill(other)), untouched);
  const savedAdded = await savedBill(added);
  assert.equal(String(savedAdded.createdBy), group.ids.Tanvir);
  assert.equal(savedAdded.version, 2);

  const { requestId, ...body } = billBody(group, { Rafi: 800 }, "equal", ["Rafi", "Sadia"]);
  assert.ok(requestId);
  const edit = (id, version, cookie = group.cookie) =>
    call("PATCH", `${group.path}/expenses/${id}`, { cookie, body: { ...body, version } });
  assertError(await edit(bill.id, 1), 409, "EDIT_CONFLICT");
  // The same user, with another member id now, may still change the bill that this user added.
  assert.equal((await edit(added.id, 2, tanvir)).status, 200);
});

test("a bill with somebody who left changes too, and this person stays at 0", async () => {
  const group = await makeGroup();
  const bill = await addBill(group, { "Tanvir R": 900 }, "equal", ["Rafi", "Tanvir", "Tanvir R"]);
  const gone = await addBill(group, { Sadia: 1 }, "equal", ["Rafi", "Tanvir", "Tanvir R"]);
  await addPayment(group, "Rafi", "Tanvir R", 300);
  const open = (await balancesOf(group)).Rafi;
  if (open < 0) await addPayment(group, "Rafi", "Sadia", -open);
  await must("DELETE", `${group.path}/members/${group.ids.Rafi}`, group.cookie);
  await mergeAndCheck(group);
  assert.equal((await savedBill(bill)).splitType, "exact");
  assert.equal((await savedBill(gone)).version, 2);
  assert.equal((await balancesOf(group)).Rafi, 0);
  const res = await call("DELETE", `${group.path}/expenses/${bill.id}`, { cookie: group.cookie });
  assertError(res, 409, "PERSON_LEFT"); // still frozen
  await checkRules(group);
});

// ---------- Payments ----------

test("payments between the two: open ones are cancelled, and all keep their old ids", async () => {
  const group = await makeGroup();
  const tanvir = await join(group, "Tanvir R");
  const pending = await addPayment(group, "Tanvir", "Tanvir R", 100);
  const back = await addPayment(group, "Tanvir R", "Tanvir", 70, tanvir);
  const confirmed = await addPayment(group, "Tanvir", "Tanvir R", 200);
  await answer(group, confirmed, "confirm", tanvir);
  const rejected = await addPayment(group, "Tanvir", "Tanvir R", 300);
  await answer(group, rejected, "reject", tanvir);
  const cancelled = await addPayment(group, "Tanvir", "Tanvir R", 400);
  await answer(group, cancelled, "cancel");
  const before = new Map();
  for (const one of [pending, back, confirmed, rejected, cancelled]) before.set(one, await savedPayment(one));
  await mergeAndCheck(group);

  for (const [one, old] of before) {
    const saved = await savedPayment(one);
    const isOpen = [pending, back, confirmed].includes(one);
    assert.equal(saved.status, isOpen ? "cancelled" : old.status);
    for (const field of ["from", "to", "recordedBy", "confirmedBy", "amount"]) {
      assert.equal(String(saved[field]), String(old[field]));
    }
    if (!isOpen) assert.deepEqual(saved, old);
  }
  // The rejected one is still on the page, with the name of the merged person.
  const data = await checkRules(group);
  assert.deepEqual(data.payments.map(({ id }) => id), [rejected.id]);
  assert.equal(data.payments[0].canCancel, false);
});

test("all other payments move to the person who stays, in every status and every field", async () => {
  const group = await makeGroup();
  const tanvir = await join(group, "Tanvir R");
  const rafi = await join(group, "Rafi");
  const payments = {};
  for (const status of ["pending", "confirmed", "rejected", "cancelled"]) {
    const sent = await addPayment(group, "Tanvir R", "Rafi", 100, tanvir);
    const got = await addPayment(group, "Rafi", "Tanvir R", 250, rafi);
    const action = { confirmed: "confirm", rejected: "reject", cancelled: "cancel" }[status];
    if (action) await answer(group, sent, action, action === "cancel" ? tanvir : rafi);
    if (action) await answer(group, got, action, action === "cancel" ? rafi : tanvir);
    payments[status] = [sent, got];
  }
  const foreign = await addPayment(group, "Sadia", "Rafi", 50);
  const untouched = JSON.stringify(await savedPayment(foreign));
  await mergeAndCheck(group);

  const keep = group.ids.Tanvir;
  for (const [status, [sent, got]] of Object.entries(payments)) {
    const [savedSent, savedGot] = [await savedPayment(sent), await savedPayment(got)];
    assert.deepEqual([savedSent.status, savedGot.status], [status, status]);
    assert.equal(String(savedSent.from), keep);
    assert.equal(String(savedSent.recordedBy), keep);
    assert.equal(String(savedGot.to), keep);
    assert.equal(String(savedGot.confirmedBy), status === "confirmed" ? keep : "null");
    assert.equal(String(savedGot.recordedBy), group.ids.Rafi);
  }
  assert.equal(JSON.stringify(await savedPayment(foreign)), untouched);
  // The same user can still answer.
  await answer(group, payments.pending[1], "confirm", tanvir);
  await checkRules(group, tanvir);
});

// ---------- People ----------

test("the user moves to the name that stays", async () => {
  const group = await makeGroup();
  const tanvir = await join(group, "Tanvir R");
  const { userId } = await memberOf(group, "Tanvir R");
  const { member } = await mustMerge(group);
  assert.deepEqual(member, { id: group.ids.Tanvir, name: "Tanvir", joined: true });

  const [keep, old] = [await memberOf(group, "Tanvir"), await memberOf(group, "Tanvir R")];
  assert.ok(keep.userId.equals(userId));
  assert.equal(keep.status, "active");
  assert.equal(old.status, "merged");
  assert.equal(String(old.mergedInto), group.ids.Tanvir);
  assert.equal(old.userId, null);

  const data = await readGroup(group, tanvir);
  assert.equal(data.myMemberId, group.ids.Tanvir);
  assert.deepEqual(data.mergedMembers, [
    { id: group.ids["Tanvir R"], name: "Tanvir R", joined: false, mergedInto: group.ids.Tanvir },
  ]);
  assert.ok(!data.members.some(({ name }) => name === "Tanvir R"));
  assert.ok(!data.balances.some(({ memberId }) => memberId === group.ids["Tanvir R"]));
  assert.deepEqual(data.formerMembers, []);
  // The name is free for a new person now.
  await must("POST", `${group.path}/members`, group.cookie, { name: "Tanvir R" });
});

test("the balances keep the order of the people, also with somebody who left", async () => {
  const group = await makeGroup();
  await must("DELETE", `${group.path}/members/${group.ids.Rafi}`, group.cookie);
  await mustMerge(group);
  const { balances } = await readGroup(group);
  const names = ["Naimul", "Rafi", "Tanvir", "Sadia"]; // Rafi left, and "Tanvir R" is merged
  assert.deepEqual(
    balances.map((row) => row.memberId),
    names.map((name) => group.ids[name]),
  );
});

test("the person who stays has joined already, or nobody of the two has", async () => {
  const group = await makeGroup();
  const tanvir = await join(group, "Tanvir");
  const { userId } = await memberOf(group, "Tanvir");
  await mustMerge(group);
  assert.ok((await memberOf(group, "Tanvir")).userId.equals(userId));
  assert.equal((await readGroup(group, tanvir)).myMemberId, group.ids.Tanvir);

  await mustMerge(group, "Rafi", "Sadia");
  assert.equal((await memberOf(group, "Rafi")).userId, null);
  await checkRules(group);
});

test("the owner is one of the two", async () => {
  // The owner's name goes away, and the other name is the owner now.
  const group = await makeGroup(["Rafi", "Naimul H"]);
  await addBill(group, { Naimul: 900 }, "equal", ["Rafi", "Naimul H"]);
  await mergeAndCheck(group, "Naimul H", "Naimul");
  let data = await checkRules(group);
  assert.equal(data.group.ownerMemberId, group.ids["Naimul H"]);
  assert.equal(data.myMemberId, group.ids["Naimul H"]);
  const line = await Activity.findOne({ groupId: group.id }).sort({ _id: -1 }).lean();
  assert.equal(line.type, "people_merged");
  assert.equal(String(line.actorMemberId), group.ids["Naimul H"]); // not the merged one
  // "Started by" finds the first person under the new name.
  assert.equal((await must("GET", `/join/${group.token}`)).startedBy, "Naimul H");

  // The owner stays.
  await mergeAndCheck(group, "Naimul H", "Rafi");
  data = await checkRules(group);
  assert.equal(data.group.ownerMemberId, group.ids["Naimul H"]);
  assert.equal(data.members.length, 1);

  // Somebody else takes care of the group: then there is no "Started by".
  const other = await makeGroup();
  await join(other, "Rafi");
  const path = `${other.path}/members/${other.ids.Naimul}`;
  await must("DELETE", path, other.cookie, { newOwnerId: other.ids.Rafi });
  assert.equal((await must("GET", `/join/${other.token}`)).startedBy, null);
});

test("who was merged before always points to the last person who stayed", async () => {
  const group = await makeGroup(["A", "B", "C", "D"]);
  await addBill(group, { A: 100, B: 200, C: 300 }, "equal", ["A", "B", "C", "D"]);
  await mergeAndCheck(group, "B", "A");
  await mergeAndCheck(group, "C", "B");
  const into = async (name) => String((await memberOf(group, name)).mergedInto);
  assert.deepEqual([await into("A"), await into("B")], [group.ids.C, group.ids.C]);
  await checkRules(group);
  // An old request for the first merge comes again: it is done, only later with more people.
  await changesNothing(group, () => mustMerge(group, "B", "A"));
  await changesNothing(group, () => mustMerge(group, "C", "A"));
});

// ---------- What is not allowed ----------

test("clear errors, and nothing changes", async () => {
  const group = await makeGroup(["Rafi", "Tanvir", "Sadia", "Tanvir R", "Mim", "Mim K"]);
  const rafi = await join(group, "Rafi");
  await join(group, "Sadia");
  await must("DELETE", `${group.path}/members/${group.ids.Mim}`, group.cookie);
  const other = await makeGroup();
  const stranger = (await signInTestUser()).cookie;
  await mustMerge(group);

  await changesNothing(group, async () => {
    const same = "Please choose two different people.";
    assertError(await merge(group, "Rafi", "Rafi"), 400, "SAME_PERSON", same);
    const capital = group.ids.Rafi.toUpperCase(); // the same id, written in another way
    assertError(await merge(group, "Rafi", capital), 400, "SAME_PERSON", same);
    const joined = "Rafi and Sadia have both joined, so you cannot merge them.";
    assertError(await merge(group, "Rafi", "Sadia"), 409, "BOTH_JOINED", joined);
    const left = "Mim has left the group, so you cannot merge this person.";
    assertError(await merge(group, "Mim", "Mim K"), 409, "PERSON_LEFT", left);
    assertError(await merge(group, "Mim K", "Mim"), 409, "PERSON_LEFT", left);
    const merged = "Tanvir R was already merged with another person.";
    assertError(await merge(group, "Mim K", "Tanvir R"), 409, "ALREADY_MERGED", merged);
    assertError(await merge(group, "Tanvir R", "Mim K"), 409, "ALREADY_MERGED", merged);
    // The other way round is another wish.
    assertError(await merge(group, "Tanvir R", "Tanvir"), 409, "ALREADY_MERGED", merged);

    assertError(await merge(group, "Tanvir", "Mim K", rafi), 403, "OWNER_ONLY");
    assertError(await merge(group, "Tanvir", "Mim K", stranger), 404, "GROUP_NOT_FOUND");
    assertError(await merge(group, "Tanvir", "Mim K", null), 401, "NOT_SIGNED_IN");
    for (const id of ["abc", "000000000000000000000000", other.ids.Rafi]) {
      assertError(await merge(group, "Tanvir", id), 404, "MEMBER_NOT_FOUND");
      assertError(await merge(group, id, "Tanvir"), 404, "MEMBER_NOT_FOUND");
    }
    const path = `${group.path}/members/merge`;
    for (const body of [undefined, {}, { keepId: group.ids.Tanvir }, { keepId: 1, removeId: {} }]) {
      assertError(await call("POST", path, { cookie: group.cookie, body }), 400, "INVALID_INPUT");
    }
  });
});

test("not in a closed group", async () => {
  const group = await makeGroup();
  await must("PATCH", group.path, group.cookie, { status: "closed" });
  await changesNothing(group, async () => {
    const message = "This group is closed, so nobody can merge people now.";
    assertError(await merge(group, "Tanvir", "Tanvir R"), 409, "GROUP_CLOSED", message);
  });
  await must("PATCH", group.path, group.cookie, { status: "active" });
  await mustMerge(group);
  await must("PATCH", group.path, group.cookie, { status: "closed" });
  await changesNothing(group, () => mustMerge(group)); // it is done already
});

test("the same merge twice changes nothing, also if my own id changed", async () => {
  const group = await makeGroup(["Rafi", "Tanvir", "Tanvir R", "Naimul H"]);
  await addBill(group, { "Tanvir R": 900 }, "equal", ["Rafi", "Tanvir", "Tanvir R"]);
  const first = await mustMerge(group);
  await changesNothing(group, async () => assert.deepEqual(await mustMerge(group), first));

  await mustMerge(group, "Naimul H", "Naimul");
  await changesNothing(group, () => mustMerge(group, "Naimul H", "Naimul"));
  assert.equal(await Activity.countDocuments({ groupId: group.id, type: "people_merged" }), 2);

  // At the same moment: one merge, one line, and every answer is fine.
  for (const [keep, old] of [["Tanvir", "Tanvir R"], ["Naimul H", "Naimul"]]) {
    const one = await makeGroup(["Rafi", "Tanvir", "Tanvir R", "Naimul H"]);
    await addBill(one, { [old]: 900 }, "equal", ["Rafi", keep, old]);
    const results = await Promise.all(Array.from({ length: 10 }, () => merge(one, keep, old)));
    for (const res of results) assert.equal(res.status, 200, res.text);
    assert.equal(await Activity.countDocuments({ groupId: one.id, type: "people_merged" }), 1);
    await checkRules(one);
  }
});

test("nothing can happen with a merged person any more", async () => {
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  await addBill(group, { Rafi: 900 }, "equal", ["Rafi", "Tanvir", "Tanvir R"]);
  await mustMerge(group);
  const { cookie, path, ids } = group;
  const member = `${path}/members/${ids["Tanvir R"]}`;
  const visitor = (await signInTestUser()).cookie;

  await changesNothing(group, async () => {
    const message = "Tanvir R was merged with another person, so this is not possible.";
    const rename = await call("PATCH", member, { cookie, body: { name: "New" } });
    assertError(rename, 409, "ALREADY_MERGED", message);
    assertError(await call("DELETE", member, { cookie }), 409, "ALREADY_MERGED", message);
    assertError(await call("POST", `${member}/bring-back`, { cookie }), 409, "ALREADY_MERGED", message);
    assertError(await call("POST", `${member}/disconnect`, { cookie }), 404, "MEMBER_NOT_FOUND");
  });

  await changesNothing(group, async () => {
    const pick = { cookie: visitor, body: { memberId: ids["Tanvir R"] } };
    assertError(await call("POST", `/join/${group.token}`, pick), 409, "NAME_JUST_TAKEN");
    const send = (address, body) => call("POST", path + address, { cookie, body });
    for (const body of [
      billBody(group, { "Tanvir R": 100 }, "equal", ["Rafi"]),
      billBody(group, { Rafi: 100 }, "equal", ["Rafi", "Tanvir R"]),
      billBody(group, { Rafi: 100 }, "exact", { "Tanvir R": 100 }),
      billBody(group, { Rafi: 50, "Tanvir R": 50 }, "treat"),
    ]) {
      assertError(await send("/expenses", body), 400, "PERSON_NOT_IN_GROUP");
    }
    for (const [from, to] of [["Rafi", "Tanvir R"], ["Tanvir R", "Rafi"]]) {
      const body = paymentBody(group, from, to, 100);
      assertError(await send("/settlements", body), 400, "PERSON_NOT_IN_GROUP");
    }
  });
  const list = await must("GET", `/join/${group.token}`, visitor);
  assert.ok(!list.people.some(({ name }) => name === "Tanvir R"));
  assert.ok(!JSON.stringify(list).includes(ids["Tanvir R"]));
  await checkRules(group, rafi);

  // The owner is at 0 and wants to leave, but a merged person cannot take care of the group.
  const res = await call("DELETE", `${path}/members/${ids.Naimul}`, {
    cookie,
    body: { newOwnerId: ids["Tanvir R"] },
  });
  assertError(res, 409, "CHOOSE_NEW_OWNER");
});

// ---------- The names for the pages ----------

test("the history keeps the old person, and every page gets the name", async () => {
  const group = await makeGroup();
  const tanvir = await join(group, "Tanvir R");
  const bill = await addBill(group, { "Tanvir R": 900 }, "equal", ["Rafi", "Tanvir R"], tanvir);
  const edited = billBody(group, { "Tanvir R": 1000 }, "equal", ["Rafi", "Tanvir R"]);
  await must("PATCH", `${group.path}/expenses/${bill.id}`, tanvir, { ...edited, version: 1 });
  const old = await Activity.find({ groupId: group.id }).sort({ _id: 1 }).lean();
  await mustMerge(group);

  const lines = await Activity.find({ groupId: group.id }).sort({ _id: 1 }).lean();
  assert.deepEqual(lines.slice(0, -1), old); // no old line changed
  const { type, actorMemberId, targetId, before, after } = lines.at(-1);
  assert.deepEqual(
    [type, String(actorMemberId), String(targetId), before, after],
    ["people_merged", group.ids.Naimul, group.ids.Tanvir, { name: "Tanvir R" }, { name: "Tanvir" }],
  );

  const mergedMembers = [
    { id: group.ids["Tanvir R"], name: "Tanvir R", joined: false, mergedInto: group.ids.Tanvir },
  ];
  const page = await must("GET", `${group.path}/expenses/${bill.id}`, tanvir);
  assert.deepEqual(page.mergedMembers, mergedMembers);
  assert.equal(page.expense.canEdit, true);
  assert.equal(page.history[0].actorMemberId, group.ids["Tanvir R"]);
  assert.equal(page.history[0].before.payers[0].memberId, group.ids["Tanvir R"]);

  const list = await must("GET", "/activity", tanvir);
  assert.deepEqual(list.groups[0].mergedMembers, mergedMembers);
  assert.ok(!list.groups[0].members.some(({ name }) => name === "Tanvir R"));
  const line = list.lines[0];
  assert.deepEqual([line.type, line.before, line.after], [type, before, after]);
  for (const answerText of [JSON.stringify(page), JSON.stringify(list)]) {
    assert.ok(!/userId|requestId|inviteToken|@example/.test(answerText));
  }
});

test("what I did under my old name is not news for me", async () => {
  const group = await makeGroup(["Rafi", "Naimul H"]);
  await addBill(group, { Rafi: 900 }, "equal", ["Rafi", "Naimul H"]);
  await mustMerge(group, "Naimul H", "Naimul");
  assert.equal((await must("GET", "/groups", group.cookie)).lastNewsAt, null);
  const rafi = await join(group, "Rafi");
  assert.ok((await must("GET", "/groups", group.cookie)).lastNewsAt);
  assert.ok((await must("GET", "/groups", rafi)).lastNewsAt);
});

// ---------- Everything or nothing ----------

test("if one save fails, nothing is changed", async (t) => {
  t.mock.method(console, "error", () => {}); // keep the test output clean
  const group = await makeGroup(["Rafi", "Naimul H"]);
  await addBill(group, { Naimul: 900 }, "equal", ["Rafi", "Naimul", "Naimul H"]);
  await addPayment(group, "Naimul", "Naimul H", 100);
  await addPayment(group, "Rafi", "Naimul", 100);

  // Every function that saves something, and how often it runs in this merge.
  const saves = [
    [Group, "findOneAndUpdate", 1],
    [Expense, "bulkSave", 1],
    [Settlement, "updateMany", 5],
    [Member.prototype, "save", 2],
    [Member, "updateMany", 1],
    [Group.prototype, "save", 1],
    [Activity, "create", 1],
  ];
  await changesNothing(group, async () => {
    for (const [owner, name, times] of saves) {
      for (let i = 0; i < times; i++) {
        const mock = t.mock.method(owner, name);
        mock.mock.mockImplementationOnce(async () => {
          throw new Error("the database stopped");
        }, i);
        assertError(await merge(group, "Naimul H", "Naimul"), 500, "SERVER_ERROR");
        assert.equal(mock.mock.callCount(), i + 1, `${name} runs`);
        mock.mock.restore();
      }
    }
  });
  await mergeAndCheck(group, "Naimul H", "Naimul");
  await checkRules(group);
});

test("the number of questions to the database does not grow with the bills", async (t) => {
  async function countCommands(bills) {
    const group = await makeGroup();
    for (let i = 0; i < bills; i++) {
      await addBill(group, { Rafi: 900 }, "equal", ["Rafi", "Tanvir", "Tanvir R"]);
    }
    const exec = t.mock.method(mongoose.Query.prototype, "exec");
    const bulk = t.mock.method(Expense, "bulkSave");
    await mustMerge(group);
    const count = exec.mock.callCount() + bulk.mock.callCount();
    exec.mock.restore();
    bulk.mock.restore();
    return count;
  }
  assert.equal(await countCommands(12), await countCommands(1));
});

// ---------- An old id after the merge ----------

// Here the merge is always finished first, so these tests do not need lucky timing.

// Naimul is the owner. Rafi, Sadia and "Tanvir R" have joined. "Tanvir" is only a name.
async function makeJoinedGroup() {
  const group = await makeGroup();
  group.cookies = { Naimul: group.cookie };
  for (const name of ["Rafi", "Sadia", "Tanvir R"]) group.cookies[name] = await join(group, name);
  return group;
}

const sendPayment = (group, who, body) =>
  call("POST", `${group.path}/settlements`, { cookie: group.cookies[who], body });
const sendBill = (group, who, body) =>
  call("POST", `${group.path}/expenses`, { cookie: group.cookies[who], body });

// [who records it, who paid, who got the money, who is merged into "Tanvir"]
const PAYMENTS = [
  ["Tanvir R", "Tanvir R", "Rafi", "Tanvir R"], // the payer is merged
  ["Tanvir R", "Rafi", "Tanvir R", "Tanvir R"], // the receiver is merged
  ["Rafi", "Rafi", "Tanvir R", "Tanvir R"], // the other person is merged
  ["Naimul", "Tanvir R", "Rafi", "Tanvir R"], // the owner records for somebody who is merged
  ["Naimul", "Naimul", "Rafi", "Naimul"], // the owner is merged and paid
  ["Naimul", "Rafi", "Naimul", "Naimul"], // the owner is merged and got the money
];

test("a new payment with an old id: a clear message, never 'not allowed'", async () => {
  for (const [who, from, to, old] of PAYMENTS) {
    const group = await makeJoinedGroup();
    const body = paymentBody(group, from, to, 100); // the page was open before the merge
    await mustMerge(group, "Tanvir", old);
    await changesNothing(group, async () => {
      const message = "Someone in this payment is not in the group.";
      assertError(await sendPayment(group, who, body), 400, "PERSON_NOT_IN_GROUP", message);
    });

    // After the page has loaded the new people, the same person can record it.
    const [newFrom, newTo] = [from, to].map((name) => (name === old ? "Tanvir" : name));
    const res = await sendPayment(group, who, paymentBody(group, newFrom, newTo, 100));
    assert.equal(res.status, 201, res.text);
    await checkRules(group);
  }
});

test("the owner is merged, and still records payments for two others", async () => {
  const group = await makeJoinedGroup();
  const body = paymentBody(group, "Rafi", "Sadia", 100);
  await mustMerge(group, "Tanvir", "Naimul");
  const res = await sendPayment(group, "Naimul", body);
  assert.equal(res.status, 201, res.text);
  assert.equal(res.data.payment.recordedBy, group.ids.Tanvir);
});

test("after a merge, a stranger to the payment is still not allowed", async () => {
  const group = await makeJoinedGroup();
  await mustMerge(group);
  await changesNothing(group, async () => {
    const body = paymentBody(group, "Tanvir", "Rafi", 100);
    assertError(await sendPayment(group, "Sadia", body), 403, "NOT_ALLOWED");
  });
});

test("saved, the answer got lost, then a merge: the same request never saves it again", async () => {
  for (const [who, from, to, old] of PAYMENTS) {
    const group = await makeJoinedGroup();
    const body = paymentBody(group, from, to, 100);
    const first = await sendPayment(group, who, body);
    assert.equal(first.status, 201, first.text);
    await mustMerge(group, "Tanvir", old);
    await changesNothing(group, async () => {
      const again = await sendPayment(group, who, body);
      assertError(again, 409, "ALREADY_SAVED");
      assert.equal(again.data.payment.id, first.data.payment.id);
    });
    assert.equal(await Settlement.countDocuments({ groupId: group.id }), 1);
  }

  // The same for a bill.
  const group = await makeJoinedGroup();
  const body = billBody(group, { "Tanvir R": 900 }, "equal", ["Rafi", "Tanvir R"]);
  const first = await sendBill(group, "Tanvir R", body);
  assert.equal(first.status, 201, first.text);
  await mustMerge(group);
  await changesNothing(group, async () => {
    const again = await sendBill(group, "Tanvir R", body);
    assertError(again, 409, "ALREADY_SAVED");
    assert.equal(again.data.expense.id, first.data.expense.id);
  });
  assert.equal(await Expense.countDocuments({ groupId: group.id }), 1);
});

test("a payment between the two: I am told that it changed, and others are not allowed", async () => {
  const group = await makeJoinedGroup();
  const { cookies } = group;
  const toOld = await addPayment(group, "Tanvir", "Tanvir R", 100);
  const fromOld = await addPayment(group, "Tanvir R", "Tanvir", 200, cookies["Tanvir R"]);
  await mustMerge(group); // both payments are cancelled now, with their old ids
  const act = (payment, action, who) =>
    call("POST", `${group.path}/settlements/${payment.id}/${action}`, { cookie: cookies[who] });

  await changesNothing(group, async () => {
    for (const payment of [toOld, fromOld]) {
      for (const action of ["confirm", "reject"]) {
        const res = await act(payment, action, "Tanvir R");
        const message = "This payment is already cancelled. Here is the newest version.";
        assertError(res, 409, "PAYMENT_CHANGED", message);
        assert.equal(res.data.payment.id, payment.id);
      }
      assert.equal((await act(payment, "cancel", "Tanvir R")).status, 200); // it is cancelled already
      for (const action of ["confirm", "reject", "cancel"]) {
        assertError(await act(payment, action, "Rafi"), 403, "NOT_ALLOWED");
      }
    }
  });
});

test("other requests with an old id: never 'not allowed' for what is mine", async () => {
  const group = await makeJoinedGroup();
  const cookie = group.cookies["Tanvir R"];
  const me = `/members/${group.ids["Tanvir R"]}`;
  const body = billBody(group, { "Tanvir R": 900 }, "equal", ["Rafi", "Tanvir R"]);
  const bill = await addBill(group, { "Tanvir R": 900 }, "equal", ["Rafi", "Tanvir R"], cookie);
  const payment = await addPayment(group, "Rafi", "Tanvir R", 100, group.cookies.Rafi);
  await mustMerge(group);
  const send = (method, address, input) =>
    call(method, group.path + address, { cookie, body: input });

  await changesNothing(group, async () => {
    assertError(await send("POST", "/expenses", body), 400, "PERSON_NOT_IN_GROUP");
    const { requestId, ...edit } = body;
    const old = await send("PATCH", `/expenses/${bill.id}`, { ...edit, version: bill.version });
    assertError(old, 409, "EDIT_CONFLICT");
    assertError(await send("PATCH", me, { name: "New" }), 409, "ALREADY_MERGED");
    assertError(await send("DELETE", me), 409, "ALREADY_MERGED");
    assertError(await send("POST", `${me}/disconnect`), 404, "MEMBER_NOT_FOUND");
  });
  // My bill and my payment have my new id, so I can still change them.
  await must("POST", `${group.path}/settlements/${payment.id}/confirm`, cookie);
  await must("DELETE", `${group.path}/expenses/${bill.id}`, cookie);
  await must("POST", `${group.path}/expenses/${bill.id}/restore`, cookie);
  await checkRules(group);

  // The owner is merged. Naimul can still do what only the owner can do.
  const owner = await makeJoinedGroup();
  await mustMerge(owner, "Tanvir", "Naimul");
  const old = owner.ids.Naimul;
  await changesNothing(owner, async () => {
    const back = await call("POST", `${owner.path}/members/${old}/bring-back`, { cookie: owner.cookie });
    assertError(back, 409, "ALREADY_MERGED");
    assertError(await merge(owner, "Sadia", old), 409, "ALREADY_MERGED");
  });
  await must("PATCH", owner.path, owner.cookie, { name: "New name" });
});

test("joining with one of the two names, before and after the merge", async () => {
  // The visitor was faster: two people have joined now, so they cannot be merged.
  const before = await makeJoinedGroup();
  await join(before, "Tanvir");
  await changesNothing(before, async () => {
    assertError(await merge(before, "Tanvir", "Tanvir R"), 409, "BOTH_JOINED");
  });

  // The merge was faster: both names belong to the person who has joined.
  const after = await makeJoinedGroup();
  await mustMerge(after);
  const { cookie } = await signInTestUser();
  await changesNothing(after, async () => {
    for (const name of ["Tanvir", "Tanvir R"]) {
      const body = { memberId: after.ids[name] };
      const res = await call("POST", `/join/${after.token}`, { cookie, body });
      assertError(res, 409, "NAME_JUST_TAKEN");
    }
  });
});

// ---------- At the same moment ----------

test("merge at the same moment as something else: no open money, and no error 500", async (t) => {
  const counts = {};
  // What the other person does, and the answers that are fine. Anybody can win.
  const others = {
    "new bill": (group) =>
      call("POST", `${group.path}/expenses`, {
        cookie: group.cookies.Rafi,
        body: billBody(group, { "Tanvir R": 900 }, "equal", ["Rafi", "Tanvir", "Tanvir R"]),
      }),
    "my new bill": (group) =>
      call("POST", `${group.path}/expenses`, {
        cookie: group.cookies["Tanvir R"],
        body: billBody(group, { Rafi: 900 }, "equal", ["Rafi", "Sadia"]),
      }),
    "new payment": (group) =>
      call("POST", `${group.path}/settlements`, {
        cookie: group.cookies["Tanvir R"],
        body: paymentBody(group, "Tanvir R", "Rafi", 500),
      }),
    joining: (group) => {
      const body = { memberId: group.ids.Tanvir };
      return call("POST", `/join/${group.token}`, { cookie: group.visitor, body });
    },
    leaving: (group) =>
      call("DELETE", `${group.path}/members/${group.ids["Tanvir R"]}`, {
        cookie: group.cookies["Tanvir R"],
      }),
    "another merge": (group) => merge(group, "Sadia", "Tanvir"),
    "the other way": (group) => merge(group, "Tanvir R", "Tanvir"),
  };
  const fine = ["OK", "PERSON_NOT_IN_GROUP", "PEOPLE_MERGED", "NAME_JUST_TAKEN", "ALREADY_MERGED"];
  fine.push("BOTH_JOINED", "PERSON_LEFT");

  for (const [what, run] of Object.entries(others)) {
    for (let i = 0; i < 12; i++) {
      await RateLimit.deleteMany(); // only 60 people can join from one address in one hour
      const group = await makeGroup();
      group.cookies = { Rafi: await join(group, "Rafi"), "Tanvir R": await join(group, "Tanvir R") };
      group.visitor = (await signInTestUser()).cookie; // for "joining"
      const wait = (i % 6) * 3;
      const [merged, other] = await Promise.all([
        sleep(i % 2 === 0 ? wait : 0).then(() => merge(group, "Tanvir", "Tanvir R")),
        sleep(i % 2 === 1 ? wait : 0).then(() => run(group)),
      ]);
      for (const [name, res] of [["merge", merged], [what, other]]) {
        const code = res.data.error?.code || "OK";
        assert.ok(fine.includes(code), `${what}, ${name}: ${res.status} ${res.text}`);
        const key = name === "merge" ? `${what}: merge ${code}` : `${what}: ${code}`;
        counts[key] = (counts[key] || 0) + 1;
      }
      await checkRules(group);
      // A second try of the other person works, or says clearly why not. Never a 404.
      if (other.data.error?.code === "PEOPLE_MERGED") {
        const again = await readGroup(group, group.cookies["Tanvir R"]);
        assert.equal(again.myMemberId, group.ids.Tanvir);
      }
    }
  }
  t.diagnostic(JSON.stringify(counts));
});

test("my id changes while my request is on its way: try again, never 'group not found'", async (t) => {
  // requireMember lets the request in. Then I am merged, and only after that the request goes on.
  const findById = Group.findById;
  const mock = t.mock.method(Group, "findById");
  const requests = {
    bill: (group) => ["POST", "/expenses", billBody(group, { Rafi: 900 }, "equal", ["Rafi"])],
    payment: (group) => ["POST", "/settlements", paymentBody(group, "Tanvir R", "Rafi", 5)],
    "my bill": (group, bill) => ["DELETE", `/expenses/${bill.id}`],
    answer: (group, bill, payment) => ["POST", `/settlements/${payment.id}/confirm`],
    name: (group) => ["PATCH", `/members/${group.ids["Tanvir R"]}`, { name: "New" }],
    group: () => ["GET", ""],
    "one bill": (group, bill) => ["GET", `/expenses/${bill.id}`],
  };
  for (const [what, make] of Object.entries(requests)) {
    const group = await makeGroup();
    const rafi = await join(group, "Rafi");
    const tanvir = await join(group, "Tanvir R");
    const bill = await addBill(group, { "Tanvir R": 900 }, "equal", ["Rafi", "Tanvir R"], tanvir);
    const payment = await addPayment(group, "Rafi", "Tanvir R", 100, rafi);
    mock.mock.mockImplementationOnce(async function (id) {
      const found = await findById.call(this, id);
      await mustMerge(group);
      return found;
    }, mock.mock.callCount());
    const [method, address, body] = make(group, bill, payment);
    const res = await call(method, group.path + address, { cookie: tanvir, body });
    assertError(res, 409, "PEOPLE_MERGED", "Two people were merged just now. Please try again.");
    assert.equal((await readGroup(group, tanvir)).myMemberId, group.ids.Tanvir, what);
    await checkRules(group);
  }
});

test("merged while the server reads the bills: no answer with half old numbers", async (t) => {
  for (const [who, path] of [["Tanvir R", "group"], ["Rafi", "group"], ["Rafi", "home"]]) {
    const group = await makeGroup();
    const cookies = { Rafi: await join(group, "Rafi"), "Tanvir R": await join(group, "Tanvir R") };
    await addBill(group, { "Tanvir R": 900 }, "equal", ["Rafi", "Tanvir", "Tanvir R"]);
    // The members are read after the bills. Merge just before that.
    const find = Member.find;
    const mock = t.mock.method(Member, "find", function (filter, ...rest) {
      const isLast = filter.groupId && !filter.userId && !filter.mergedInto && !filter.status;
      if (!isLast) return find.call(this, filter, ...rest);
      mock.mock.restore();
      const query = find.call(this, filter, ...rest);
      const exec = query.exec;
      query.exec = async function (...args) {
        await mustMerge(group);
        return exec.apply(this, args);
      };
      return query;
    });
    const address = path === "home" ? "/groups" : group.path;
    const res = await call("GET", address, { cookie: cookies[who] });
    assertError(res, 409, "PEOPLE_MERGED");
    assert.equal((await call("GET", address, { cookie: cookies[who] })).status, 200);
  }
});

// ---------- Many random groups ----------

// Random bills and payments go directly into the database, because 300 groups with the API take
// minutes. Joining, leaving and merging go through the API. `names[0]` is the owner.
async function fillGroup(group, names) {
  const random = (max) => 1 + Math.floor(Math.random() * max);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const some = () => {
    const found = names.filter(() => Math.random() < 0.6);
    return found.length > 0 ? found : [pick(names)];
  };
  const idOf = () => group.ids[pick(names)];
  const common = { groupId: group.id, title: "Dinner", date: "2026-12-28" };

  const bills = Array.from({ length: 6 }, (_, splitSeed) => {
    const splitType = pick(["equal", "shares", "exact", "treat"]);
    const max = pick([2, 90000]); // with very small bills, some shares are 0
    const payers = some().map((name) => ({ memberId: group.ids[name], amount: random(max) }));
    const amount = sumOf(payers);
    const people = some().map((name) => ({
      memberId: group.ids[name],
      weight: splitType === "shares" ? random(9) : 1,
    }));
    let splits = payers;
    if (splitType !== "treat") {
      splits = splitAmount(amount, people, splitSeed).map((row, i) => ({ ...row, weight: people[i].weight }));
    }
    if (splitType === "exact") {
      splits = splits.filter((row) => row.amount > 0).map(({ memberId, amount: part }) => ({ memberId, amount: part }));
    }
    const deletedAt = Math.random() < 0.25 ? new Date() : null;
    const requestId = newId();
    return { ...common, requestId, createdBy: idOf(), amount, payers, splitType, splits, splitSeed, deletedAt };
  });
  await Expense.insertMany(bills);

  const payments = Array.from({ length: 8 }, () => {
    const from = pick(names);
    const to = pick(names.filter((name) => name !== from));
    const status = pick(["pending", "confirmed", "rejected", "cancelled"]);
    return {
      ...paymentBody(group, from, to, random(50000)),
      groupId: group.id,
      status,
      recordedBy: idOf(),
      confirmedBy: status === "confirmed" ? group.ids[to] : null,
    };
  });
  await Settlement.insertMany(payments);
}

const OPEN = { status: { $in: ["pending", "confirmed"] } };

// Bill by bill: one person has both amounts, and nobody else's amount changes by even 1 poisha.
function checkBill(group, before, after, keepId, oldId) {
  const isIn = (rows, id) => rows.some((row) => String(row.memberId) === id);
  const isBoth = isIn(before.splits, keepId) && isIn(before.splits, oldId);
  for (const list of ["payers", "splits"]) {
    const amountOf = (bill, id) => sumOf(bill[list].filter((row) => String(row.memberId) === id));
    for (const id of Object.values(group.ids)) {
      if (![keepId, oldId].includes(id)) assert.equal(amountOf(after, id), amountOf(before, id));
    }
    assert.equal(amountOf(after, keepId), amountOf(before, keepId) + amountOf(before, oldId));
    const people = after[list].map((row) => String(row.memberId));
    assert.equal(new Set(people).size, people.length);
  }
  const { payers, splits, createdBy } = before;
  const isChanged = isIn(payers, oldId) || isIn(splits, oldId) || String(createdBy) === oldId;
  assert.equal(after.version, before.version + (isChanged ? 1 : 0));
  const newType = isBoth && before.splitType !== "treat" ? "exact" : before.splitType;
  assert.equal(after.splitType, newType);
  return isBoth;
}

test("300 random groups: the balance of one is the sum of the two, and nobody else changes", async (t) => {
  const users = [];
  for (let i = 0; i < 3; i++) users.push((await signInTestUser()).cookie);
  const counts = { merges: 0, both: 0, cancelled: 0, owner: 0, left: 0 };
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  async function playOneGroup() {
    const names = ["Naimul", "A", "B", "C", "D", "E"];
    const group = await makeGroup(names.slice(1), { cookie: users[0] });
    const joined = new Set(["Naimul", "A", "B"]);
    for (const [name, cookie] of [["A", users[1]], ["B", users[2]]]) {
      await must("POST", `/join/${group.token}`, cookie, { memberId: group.ids[name] });
    }
    await fillGroup(group, names);

    // Sometimes somebody left before the merge. E pays or gets what is open, and then leaves.
    if (Math.random() < 0.5) {
      const open = (await balancesOf(group)).E;
      if (open < 0) await addPayment(group, "E", "D", -open);
      if (open > 0) await addPayment(group, "D", "E", open);
      const res = await call("DELETE", `${group.path}/members/${group.ids.E}`, { cookie: users[0] });
      if (res.status === 200) {
        names.pop();
        counts.left += 1;
      } else assertError(res, 409, "PAYMENT_WAITING");
    }

    // Two merges, one after the other.
    for (let i = 0; i < 2; i++) {
      const keep = pick(names);
      const old = pick(names.filter((name) => name !== keep && !(joined.has(name) && joined.has(keep))));
      const findBills = () => Expense.find({ groupId: group.id }).sort({ _id: 1 }).lean();
      const countOpen = () => Settlement.countDocuments({ groupId: group.id, ...OPEN });
      const [bills, open] = [await findBills(), await countOpen()];
      const { ownerMemberId } = await Group.findById(group.id).lean();
      await mergeAndCheck(group, keep, old, users[0]);

      const changed = await findBills();
      for (const [n, before] of bills.entries()) {
        const isBoth = checkBill(group, before, changed[n], group.ids[keep], group.ids[old]);
        if (isBoth) counts.both += 1;
      }
      counts.cancelled += open - (await countOpen());
      if (String(ownerMemberId) === group.ids[old]) counts.owner += 1;
      counts.merges += 1;
      if (joined.has(old)) joined.add(keep);
      names.splice(names.indexOf(old), 1);
      await checkRules(group, users[0]);
    }
  }

  // Ten at a time, so the test is faster.
  for (let i = 0; i < 300; i += 10) {
    await RateLimit.deleteMany();
    await Promise.all(Array.from({ length: 10 }, playOneGroup));
  }
  t.diagnostic(JSON.stringify(counts));
  // Each of these happens about 50 times or more, so 0 means that the test is broken.
  assert.ok(counts.both > 0 && counts.cancelled > 0 && counts.owner > 0 && counts.left > 0);
});
