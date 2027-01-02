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

const memberPath = (group, name) => `${group.path}/members/${group.ids[name] || name}`;
const rename = (group, name, newName, cookie = group.cookie) =>
  call("PATCH", memberPath(group, name), { cookie, body: { name: newName } });
// `newOwner` is a name. Without a cookie it is the owner who removes this person.
const remove = (group, name, cookie = group.cookie, newOwner) =>
  call("DELETE", memberPath(group, name), {
    cookie,
    body: newOwner && { newOwnerId: group.ids[newOwner] || newOwner },
  });
const bringBack = (group, name, cookie = group.cookie) =>
  call("POST", `${memberPath(group, name)}/bring-back`, { cookie });
const joinWith = (group, cookie, body) => call("POST", `/join/${group.token}`, { cookie, body });
const look = (group, cookie) => must("GET", `/join/${group.token}`, cookie);
const readGroup = (group, cookie = group.cookie) => must("GET", group.path, cookie);
const readBill = (group, bill, cookie = group.cookie) =>
  must("GET", `${group.path}/expenses/${bill.id}`, cookie);
const answer = (group, payment, action, cookie = group.cookie) =>
  call("POST", `${group.path}/settlements/${payment.id}/${action}`, { cookie });
const close = (group, status = "closed") => must("PATCH", group.path, group.cookie, { status });

async function mustWork(promise) {
  const res = await promise;
  assert.ok(res.status < 300, res.text);
  return res.data;
}

// A bill for only some of the people. Everybody pays the same share.
const billFor = async (group, payer, amount, names, cookie = group.cookie) => {
  const people = names.map((name) => ({ memberId: group.ids[name] }));
  const body = { ...billBody(group, payer, amount), people };
  return (await must("POST", `${group.path}/expenses`, cookie, body)).expense;
};

const memberOf = (group, name) => Member.findById(group.ids[name]).lean();

// Everything in the database that belongs to one group, as text. Compare it before and after.
async function everything(group) {
  const found = await Promise.all([
    Group.find({ _id: group.id }).lean(),
    ...[Member, Expense, Settlement, Activity].map((Model) =>
      Model.find({ groupId: group.id }).sort({ _id: 1 }).lean(),
    ),
  ]);
  return JSON.stringify(found);
}

// The last lines of the history: [type, who, about whom]
async function lastLines(group, count) {
  const nameOf = (id) => Object.keys(group.ids).find((name) => group.ids[name] === String(id));
  const lines = await Activity.find({ groupId: group.id }).sort({ _id: -1 }).limit(count);
  return lines.reverse().map((line) => [line.type, nameOf(line.actorMemberId), nameOf(line.targetId)]);
}

// Nothing in the database may change while this runs.
async function changesNothing(group, run) {
  const before = await everything(group);
  await run();
  assert.equal(await everything(group), before);
}

// The two rules that must always be true. Gives back the balances from the server.
async function checkRules(group, cookie) {
  const [data, members, saved] = await Promise.all([
    readGroup(group, cookie),
    Member.find({ groupId: group.id }).lean(),
    Group.findById(group.id).lean(),
  ]);
  const balanceOf = (id) => data.balances.find((row) => row.memberId === String(id)).amount;
  assert.equal(data.balances.reduce((sum, row) => sum + row.amount, 0), 0);
  for (const member of members.filter(({ status }) => status === "left")) {
    assert.equal(balanceOf(member._id), 0, `${member.name} left with an open balance`);
  }
  const owner = members.find((member) => member._id.equals(saved.ownerMemberId));
  assert.equal(owner.status, "active");
  assert.ok(owner.userId, "the owner has joined");
  return data;
}

const OWNER_MESSAGE = "Only the person who takes care of the group can do this.";

// ---------- Rename ----------

test("rename: myself, and the owner everybody", async () => {
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");

  const mine = await rename(group, "Rafi", "  Rafi Khan ", rafi);
  assert.deepEqual(mine.data, { member: { id: group.ids.Rafi, name: "Rafi Khan", joined: true } });
  await mustWork(rename(group, "Sadia", "Sadia Islam"));
  await mustWork(rename(group, "Rafi", "Rafi"));
  await mustWork(rename(group, "Naimul", "naimul")); // only a small letter, and it is my own name
  const names = (await readGroup(group)).members.map((member) => member.name);
  assert.deepEqual(names, ["naimul", "Rafi", "Sadia Islam"]);
  assert.deepEqual(await lastLines(group, 4), [
    ["member_renamed", "Rafi", "Rafi"],
    ["member_renamed", "Naimul", "Sadia"],
    ["member_renamed", "Naimul", "Rafi"],
    ["member_renamed", "Naimul", "Naimul"],
  ]);

  // "Activity" gets the old and the new name, and nothing else.
  const { lines } = await must("GET", "/activity", rafi);
  const line = lines.find(({ targetId }) => targetId === group.ids.Sadia);
  assert.deepEqual([line.before, line.after], [{ name: "Sadia" }, { name: "Sadia Islam" }]);
});

test("rename: what is not allowed changes nothing", async () => {
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  const stranger = (await signInTestUser()).cookie;
  const other = await makeGroup();

  await changesNothing(group, async () => {
    assertError(await rename(group, "Sadia", "New", rafi), 403, "OWNER_ONLY", OWNER_MESSAGE);
    assertError(await rename(group, "Naimul", "New", rafi), 403, "OWNER_ONLY");
    assertError(await rename(group, "Rafi", "New", stranger), 404, "GROUP_NOT_FOUND");
    for (const id of [other.ids.Rafi, newId(), "abc"]) {
      assertError(await rename(group, id, "New"), 404, "MEMBER_NOT_FOUND");
    }
    for (const bad of ["", "   ", "a".repeat(41), 5, undefined]) {
      assert.equal((await rename(group, "Rafi", bad)).status, 400);
    }
    const taken = "SADIA is already in this group. Try a small change, like SADIA K.";
    assertError(await rename(group, "Rafi", "SADIA", rafi), 409, "NAME_TAKEN", taken);
    // The same name again: fine, but no new line and no new version.
    assert.equal((await rename(group, "Rafi", "Rafi", rafi)).status, 200);
  });
  await mustWork(rename(group, "Rafi", "a".repeat(40)));
});

// ---------- Leave and remove ----------

test("leave: the person stays in the database, and sees nothing of the group any more", async () => {
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  const bill = await addBill(group, "Naimul", 30000, rafi);
  const payment = await addPayment(group, "Rafi", "Naimul", 10000, rafi);
  await mustWork(answer(group, payment, "confirm"));
  const before = await memberOf(group, "Rafi");

  const res = await remove(group, "Rafi", rafi);
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(res.data.member, { id: group.ids.Rafi, name: "Rafi", joined: true });
  const after = await memberOf(group, "Rafi");
  assert.equal(after.status, "left");
  assert.deepEqual(after.userId, before.userId);
  assert.deepEqual(await lastLines(group, 1), [["member_left", "Rafi", "Rafi"]]);

  // 404 for every address of this group. Nothing changes.
  const { ids, path } = group;
  await changesNothing(group, async () => {
    const tries = [
      ["GET", ""],
      ["PATCH", "", { name: "New" }],
      ["DELETE", ""],
      ["GET", "/link"],
      ["POST", "/link/reset"],
      ["POST", "/members", { name: "New" }],
      ["PATCH", `/members/${ids.Rafi}`, { name: "New" }],
      ["DELETE", `/members/${ids.Rafi}`],
      ["POST", `/members/${ids.Rafi}/bring-back`],
      ["POST", `/members/${ids.Rafi}/disconnect`],
      ["POST", "/expenses", billBody(group, "Naimul", 300)],
      ["GET", `/expenses/${bill.id}`],
      ["PATCH", `/expenses/${bill.id}`, { version: 1, ...billBody(group, "Naimul", 300) }],
      ["DELETE", `/expenses/${bill.id}`],
      ["POST", `/expenses/${bill.id}/restore`],
      ["POST", "/settlements", paymentBody(group, "Rafi", "Naimul", 300)],
      ["POST", `/settlements/${payment.id}/confirm`],
      ["POST", `/settlements/${payment.id}/reject`],
      ["POST", `/settlements/${payment.id}/cancel`],
    ];
    for (const [method, address, body] of tries) {
      const tried = await call(method, path + address, { cookie: rafi, body });
      assertError(tried, 404, "GROUP_NOT_FOUND");
    }
  });
  assert.deepEqual((await must("GET", "/groups", rafi)).groups, []);
  assert.deepEqual((await must("GET", "/activity", rafi)).lines, []);

  // The others still see the name and the same numbers, on both pages.
  const former = [{ id: ids.Rafi, name: "Rafi", joined: true }];
  const data = await checkRules(group);
  assert.deepEqual(data.formerMembers, former);
  assert.deepEqual(data.members.map(({ name }) => name), ["Naimul", "Sadia"]);
  assert.equal(data.totalSpent, 30000);
  const page = await readBill(group, bill);
  assert.deepEqual(page.formerMembers, former);
  assert.deepEqual(page.members, data.members);
  assert.doesNotMatch(JSON.stringify([data, page]), /userId|email|inviteToken|requestId/);
});

test("remove: only the owner, and a second time changes nothing", async () => {
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  const other = await makeGroup();

  await changesNothing(group, async () => {
    assertError(await remove(group, "Sadia", rafi), 403, "OWNER_ONLY", OWNER_MESSAGE);
    assertError(await remove(group, "Naimul", rafi), 403, "OWNER_ONLY");
    for (const id of [other.ids.Rafi, newId(), "abc"]) {
      assertError(await remove(group, id), 404, "MEMBER_NOT_FOUND");
    }
  });
  await mustWork(remove(group, "Sadia"));
  await mustWork(remove(group, "Rafi"));
  assert.deepEqual(await lastLines(group, 2), [
    ["member_removed", "Naimul", "Sadia"],
    ["member_removed", "Naimul", "Rafi"],
  ]);
  await changesNothing(group, () => mustWork(remove(group, "Sadia")));
  assertError(await call("GET", group.path, { cookie: rafi }), 404, "GROUP_NOT_FOUND");

  // Two taps at the same moment: one line.
  const twice = await makeGroup();
  const results = await Promise.all([remove(twice, "Sadia"), remove(twice, "Sadia")]);
  assert.deepEqual(results.map(({ status }) => status), [200, 200]);
  assert.equal(await Activity.countDocuments({ groupId: twice.id, type: "member_removed" }), 1);
});

test("leave only with the balance 0, and the message says what is open", async () => {
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  await billFor(group, "Rafi", 94000, ["Rafi", "Sadia"]); // Sadia owes 470

  await changesNothing(group, async () => {
    const tries = [
      [await remove(group, "Sadia"), "Sadia still owes ৳470."],
      [await remove(group, "Rafi"), "Rafi still gets ৳470."],
      [await remove(group, "Rafi", rafi), "You still get ৳470."],
    ];
    for (const [res, message] of tries) assertError(res, 409, "BALANCE_NOT_ZERO", message);
  });
  await billFor(group, "Sadia", 100050, ["Rafi"]);
  const message = "You still owe ৳530.50.";
  assertError(await remove(group, "Rafi", rafi), 409, "BALANCE_NOT_ZERO", message);
});

test("leave only if no payment waits for somebody who can answer", async () => {
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  await billFor(group, "Rafi", 47000, ["Naimul"]);
  const payment = await addPayment(group, "Naimul", "Rafi", 47000); // pending, so Rafi is at 0

  await changesNothing(group, async () => {
    const toMe = "You still have to answer a payment of ৳470 from Naimul.";
    assertError(await remove(group, "Rafi", rafi), 409, "PAYMENT_WAITING", toMe);
    const fromMe = "Rafi still has to answer a payment of ৳470 from you.";
    assertError(await remove(group, "Rafi"), 409, "PAYMENT_WAITING", fromMe);
    assertError(await remove(group, "Naimul", group.cookie, "Rafi"), 409, "PAYMENT_WAITING", fromMe);
  });
  await mustWork(remove(group, "Sadia")); // has nothing to do with it
  await mustWork(answer(group, payment, "confirm", rafi));
  await mustWork(remove(group, "Rafi", rafi));
});

test("a payment that nobody can answer does not keep anybody in the group", async () => {
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  await billFor(group, "Sadia", 47000, ["Rafi"]);
  const payment = await addPayment(group, "Rafi", "Sadia", 47000, rafi);

  // Sadia has never joined, so Rafi does not wait for her.
  await mustWork(remove(group, "Rafi", rafi));
  await checkRules(group);

  // Now Sadia joins. Rafi is gone, so she cannot say "no" any more, and nothing waits for her.
  const sadia = await join(group, "Sadia");
  const data = await checkRules(group, sadia);
  assert.deepEqual(data.payments.map((one) => [one.status, one.canConfirm]), [["pending", false]]);
  assert.equal(data.isAllSquare, true);
  assert.equal((await must("GET", "/groups", sadia)).groups[0].toConfirm, 0);
  for (const action of ["confirm", "reject"]) {
    assertError(await answer(group, payment, action, sadia), 409, "PERSON_LEFT");
  }
  await mustWork(remove(group, "Sadia", sadia)); // and she can leave too

  // When both are back, she can answer again.
  await mustWork(joinWith(group, rafi, { comeBack: true }));
  await mustWork(joinWith(group, sadia, { comeBack: true }));
  assert.equal((await readGroup(group, sadia)).payments[0].canConfirm, true);
  await mustWork(answer(group, payment, "reject", sadia));
  await checkRules(group);
});

test("the owner leaves only with a new owner who has joined", async () => {
  const group = await makeGroup();
  const alone = "Nobody else has joined this group, so you cannot leave it. You can close or delete it.";
  assertError(await remove(group, "Naimul"), 409, "NOBODY_ELSE_JOINED", alone);
  const rafi = await join(group, "Rafi");
  const other = await makeGroup();

  await changesNothing(group, async () => {
    for (const wrong of [undefined, "Sadia", "Naimul", other.ids.Naimul, "abc"]) {
      assertError(await remove(group, "Naimul", group.cookie, wrong), 409, "CHOOSE_NEW_OWNER");
    }
    const body = { newOwnerId: 5 };
    const res = await call("DELETE", memberPath(group, "Naimul"), { cookie: group.cookie, body });
    assert.equal(res.status, 400);
  });

  await mustWork(remove(group, "Naimul", group.cookie, "Rafi"));
  assert.deepEqual(await lastLines(group, 2), [
    ["owner_changed", "Naimul", "Rafi"],
    ["member_left", "Naimul", "Naimul"],
  ]);
  const data = await checkRules(group, rafi);
  assert.equal(data.group.ownerMemberId, group.ids.Rafi);
  await mustWork(rename(group, "Sadia", "Sadia K", rafi)); // Rafi can do everything now
  await must("PATCH", group.path, rafi, { name: "Rafi's trip" });
  assert.equal((await look(group)).startedBy, null); // Rafi did not start it

  // The first owner comes back as a normal member.
  await mustWork(joinWith(group, group.cookie, { comeBack: true }));
  assertError(await rename(group, "Sadia", "New"), 403, "OWNER_ONLY");
  await checkRules(group, rafi);
});

test("who removes somebody else stays the owner, also with a newOwnerId", async () => {
  const group = await makeGroup();
  await join(group, "Rafi");
  await mustWork(remove(group, "Sadia", group.cookie, "Rafi"));
  assert.equal((await checkRules(group)).group.ownerMemberId, group.ids.Naimul);
});

// ---------- Bring back ----------

test("bring back: only the owner, and only who never joined", async () => {
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  await mustWork(remove(group, "Sadia"));

  await changesNothing(group, async () => {
    assertError(await bringBack(group, "Sadia", rafi), 403, "OWNER_ONLY", OWNER_MESSAGE);
    assertError(await bringBack(group, newId()), 404, "MEMBER_NOT_FOUND");
    assert.equal((await bringBack(group, "Rafi")).status, 200); // is here already
  });
  const back = await mustWork(bringBack(group, "Sadia"));
  assert.deepEqual(back.member, { id: group.ids.Sadia, name: "Sadia", joined: false });
  assert.deepEqual(await lastLines(group, 1), [["member_brought_back", "Naimul", "Sadia"]]);
  await changesNothing(group, () => mustWork(bringBack(group, "Sadia"))); // the second tap

  await mustWork(remove(group, "Rafi"));
  const message = "Rafi can come back with the invite link.";
  assertError(await bringBack(group, "Rafi"), 409, "HAS_JOINED", message);
});

test("bring back: a name that is taken now, and a full group", async () => {
  const group = await makeGroup();
  await mustWork(remove(group, "Sadia"));
  const { member } = await must("POST", `${group.path}/members`, group.cookie, { name: "sadia" });
  await changesNothing(group, async () => {
    const message = "Another person in this group is called Sadia now. Change that name first.";
    assertError(await bringBack(group, "Sadia"), 409, "NAME_TAKEN", message);
  });

  await mustWork(rename(group, member.id, "Sadia 2"));
  const more = Array.from({ length: 47 }, (_, i) => ({ groupId: group.id, name: `Friend ${i}` }));
  await Member.insertMany(more); // 50 active people
  assertError(await bringBack(group, "Sadia"), 409, "GROUP_FULL");
  await mustWork(remove(group, member.id));
  await mustWork(bringBack(group, "Sadia"));
});

// ---------- Bills and payments with somebody who left ----------

const PERSON_LEFT_BILL = "Sadia has left the group, so this bill cannot change any more.";

test("a bill with somebody who left cannot change, until this person is back", async () => {
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  const treat = { ...billBody(group, "Sadia", 900), splitType: "treat", people: undefined };
  const paid = (await must("POST", `${group.path}/expenses`, group.cookie, treat)).expense;
  const shared = await billFor(group, "Rafi", 50000, ["Sadia"]);
  const deleted = await billFor(group, "Rafi", 900, ["Sadia"]);
  const without = await billFor(group, "Rafi", 900, ["Rafi", "Naimul"]);
  await must("DELETE", `${group.path}/expenses/${deleted.id}`, group.cookie);
  await addPayment(group, "Sadia", "Rafi", 50000, rafi); // recorded by Rafi, so it is confirmed
  await mustWork(remove(group, "Sadia"));

  const billPath = (bill) => `${group.path}/expenses/${bill.id}`;
  const edit = (bill, names = ["Rafi"]) => ({
    version: bill.version,
    ...billBody(group, "Rafi", 700),
    people: names.map((name) => ({ memberId: group.ids[name] })),
  });
  await changesNothing(group, async () => {
    for (const cookie of [group.cookie, rafi]) {
      for (const bill of [shared, paid]) {
        if (bill === paid && cookie === rafi) continue; // not Rafi's bill
        const edited = await call("PATCH", billPath(bill), { cookie, body: edit(bill) });
        assertError(edited, 409, "PERSON_LEFT", PERSON_LEFT_BILL);
        const gone = await call("DELETE", billPath(bill), { cookie });
        assertError(gone, 409, "PERSON_LEFT", PERSON_LEFT_BILL);
      }
      const restored = await call("POST", `${billPath(deleted)}/restore`, { cookie });
      assertError(restored, 409, "PERSON_LEFT", PERSON_LEFT_BILL);
    }
    // Nobody can put this person into another bill.
    const cookie = group.cookie;
    const body = edit(without, ["Rafi", "Sadia"]);
    assertError(await call("PATCH", billPath(without), { cookie, body }), 400, "PERSON_NOT_IN_GROUP");
    const added = await call("POST", `${group.path}/expenses`, {
      cookie,
      body: billBody(group, "Rafi", 900),
    });
    assertError(added, 400, "PERSON_NOT_IN_GROUP");
  });

  const flags = async () => {
    const { expenses } = await readGroup(group);
    const canEdit = (bill) => expenses.find(({ id }) => id === bill.id).canEdit;
    const pages = await Promise.all([shared, deleted].map((bill) => readBill(group, bill)));
    return [
      ...[paid, shared, without].map(canEdit),
      pages[0].expense.canEdit,
      pages[1].expense.canRestore,
    ];
  };
  assert.deepEqual(await flags(), [false, false, true, false, false]);
  await checkRules(group);
  await mustWork(bringBack(group, "Sadia"));
  assert.deepEqual(await flags(), [true, true, true, true, true]);
  await must("DELETE", billPath(shared), group.cookie);
});

test("a payment with somebody who left cannot change", async () => {
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  await billFor(group, "Naimul", 50000, ["Sadia"]);
  await billFor(group, "Sadia", 20000, ["Rafi"]);
  const confirmed = await addPayment(group, "Sadia", "Naimul", 50000); // I got it
  const waiting = await addPayment(group, "Rafi", "Sadia", 20000, rafi);
  const before = await readGroup(group, rafi);
  assert.equal(before.payments.find(({ id }) => id === waiting.id).canCancel, true);
  await mustWork(remove(group, "Sadia"));

  await changesNothing(group, async () => {
    const message = "Sadia has left the group, so this payment cannot change any more.";
    assertError(await answer(group, confirmed, "cancel"), 409, "PERSON_LEFT", message);
    assertError(await answer(group, waiting, "cancel", rafi), 409, "PERSON_LEFT", message);
    // The same thing again is still fine, and the answer knows that it cannot change.
    const again = await mustWork(answer(group, confirmed, "confirm"));
    assert.deepEqual([again.payment.canConfirm, again.payment.canCancel], [false, false]);
    const body = paymentBody(group, "Rafi", "Sadia", 300);
    const added = await call("POST", `${group.path}/settlements`, { cookie: rafi, body });
    assertError(added, 400, "PERSON_NOT_IN_GROUP");
  });
  for (const cookie of [group.cookie, rafi]) {
    for (const payment of (await readGroup(group, cookie)).payments) {
      assert.deepEqual([payment.canConfirm, payment.canCancel], [false, false]);
    }
  }
});

test("the number of questions to the database does not grow with the bills", async (t) => {
  const group = await makeGroup();
  const bill = await billFor(group, "Naimul", 300, ["Naimul"]);
  await mustWork(remove(group, "Sadia"));
  let count = 0;
  mongoose.set("debug", () => (count += 1));
  t.after(() => mongoose.set("debug", false));
  const countFor = async (run) => {
    count = 0;
    await run();
    return count;
  };
  const few = await countFor(() => readGroup(group));
  const one = await countFor(() => readBill(group, bill));
  for (let i = 0; i < 12; i++) await billFor(group, "Naimul", 300, ["Naimul"]);
  assert.equal(await countFor(() => readGroup(group)), few);
  assert.equal(await countFor(() => readBill(group, bill)), one);
});

// ---------- Coming back with the invite link ----------

test("coming back: the same person again, with all old bills", async () => {
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  await billFor(group, "Rafi", 50000, ["Rafi"], rafi);
  assert.equal((await look(group, rafi)).leftAs, null); // still here
  const before = await readGroup(group, rafi);
  await mustWork(remove(group, "Rafi", rafi));

  const looked = await look(group, rafi);
  assert.deepEqual([looked.leftAs, looked.myGroupId], ["Rafi", null]);
  assert.deepEqual(looked.people.map(({ name }) => name), ["Naimul", "Sadia"]);
  const stranger = (await signInTestUser()).cookie;
  for (const cookie of [undefined, stranger, group.cookie]) {
    assert.equal((await look(group, cookie)).leftAs, null); // only for me
  }

  await changesNothing(group, async () => {
    const message = "You were here before as Rafi. Please join again with that name.";
    for (const body of [{ memberId: group.ids.Sadia }, { name: "Rafi" }, { name: "New" }]) {
      assertError(await joinWith(group, rafi, body), 409, "WAS_HERE", message);
    }
    for (const body of [{ comeBack: false }, { comeBack: true, memberId: group.ids.Sadia }, {}]) {
      assert.equal((await joinWith(group, rafi, body)).status, 400);
    }
    assertError(await joinWith(group, stranger, { comeBack: true }), 409, "NOT_HERE_BEFORE");
  });

  const back = await mustWork(joinWith(group, rafi, { comeBack: true }));
  assert.deepEqual(back, { groupId: group.id, memberId: group.ids.Rafi });
  assert.deepEqual(await lastLines(group, 1), [["member_came_back", "Rafi", "Rafi"]]);
  const after = await readGroup(group, rafi);
  assert.deepEqual(after.expenses, before.expenses);
  assert.deepEqual(after.members, before.members);
  await changesNothing(group, () => mustWork(joinWith(group, rafi, { comeBack: true }))); // again
});

test("coming back: somebody else has my name now", async () => {
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  await mustWork(remove(group, "Rafi"));
  await must("POST", `${group.path}/members`, group.cookie, { name: "RAFI" });

  await changesNothing(group, async () => {
    assertError(await joinWith(group, rafi, { comeBack: true }), 409, "NAME_TAKEN");
    const sadia = { comeBack: true, name: "sadia" };
    assertError(await joinWith(group, rafi, sadia), 409, "NAME_TAKEN");
    assert.equal((await joinWith(group, rafi, { comeBack: true, name: " " })).status, 400);
  });
  const back = await mustWork(joinWith(group, rafi, { comeBack: true, name: " Rafi K " }));
  assert.equal(back.memberId, group.ids.Rafi);
  assert.equal((await memberOf(group, "Rafi")).name, "Rafi K");
});

test("coming back: a full group, and a new link stops a removed person", async () => {
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  await mustWork(remove(group, "Rafi"));
  const more = Array.from({ length: 48 }, (_, i) => ({ groupId: group.id, name: `Friend ${i}` }));
  await Member.insertMany(more); // 50 active people
  assertError(await joinWith(group, rafi, { comeBack: true }), 409, "GROUP_FULL");
  await must("POST", `${group.path}/link/reset`, group.cookie);
  assertError(await joinWith(group, rafi, { comeBack: true }), 404, "LINK_NOT_FOUND");
});

test("in a closed group nobody is renamed, leaves, or comes back", async () => {
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  await must("POST", `${group.path}/members`, group.cookie, { name: "Tanvir" });
  await mustWork(remove(group, "Sadia"));
  const sadia = group.ids.Sadia;
  await mustWork(remove(group, "Rafi", rafi));
  await close(group);

  await changesNothing(group, async () => {
    const tanvir = (await readGroup(group)).members[1].id;
    const closed = "This group is closed, so nobody can";
    const tries = [
      [await rename(group, tanvir, "New"), `${closed} change names now.`],
      [await remove(group, tanvir), `${closed} leave it now.`],
      [await bringBack(group, sadia), `${closed} come back now.`],
      [await joinWith(group, rafi, { comeBack: true }), `${closed} join it now.`],
    ];
    for (const [res, message] of tries) assertError(res, 409, "GROUP_CLOSED", message);
  });
});

test("if the history cannot be saved, nothing is saved", async (t) => {
  t.mock.method(console, "error", () => {}); // keep the test output clean
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  const { member } = await must("POST", `${group.path}/members`, group.cookie, { name: "Tanvir" });
  await mustWork(remove(group, "Sadia"));
  const create = t.mock.method(Activity, "create");
  const fail = async () => {
    throw new Error("the database stopped");
  };
  await changesNothing(group, async () => {
    const tries = [
      () => rename(group, "Rafi", "New"),
      () => remove(group, member.id),
      () => remove(group, "Naimul", group.cookie, "Rafi"),
      () => bringBack(group, "Sadia"),
    ];
    for (const run of tries) {
      create.mock.mockImplementationOnce(fail, create.mock.callCount());
      assertError(await run(), 500, "SERVER_ERROR");
    }
  });
  assert.equal((await readGroup(group, rafi)).members.length, 3);
});

// ---------- At the same moment ----------

test("leave while a friend adds a bill with me, 20 times: never gone with open money", async (t) => {
  let left = 0;
  for (let i = 0; i < 20; i++) {
    const group = await makeGroup();
    const rafi = await join(group, "Rafi");
    // One of the two starts a bit later, in turns, so each of them can win.
    const [gone, added] = await Promise.all([
      sleep(i % 2 === 0 ? i / 2 : 0).then(() => remove(group, "Rafi", rafi)),
      sleep(i % 2 === 1 ? i : 0).then(() =>
        call("POST", `${group.path}/expenses`, {
          cookie: group.cookie,
          body: billBody(group, "Naimul", 900),
        }),
      ),
    ]);
    if (gone.status === 200) {
      left += 1;
      assertError(added, 400, "PERSON_NOT_IN_GROUP");
    } else {
      assertError(gone, 409, "BALANCE_NOT_ZERO", "You still owe ৳3.");
      assert.equal(added.status, 201, added.text);
    }
    await checkRules(group);
  }
  t.diagnostic(`left ${left} times, had to stay ${20 - left} times`);
});

test("leave first or the bill first: the slower one gets a clear error", async () => {
  const send = (group) =>
    call("POST", `${group.path}/expenses`, {
      cookie: group.cookie,
      body: billBody(group, "Naimul", 900),
    });

  const gone = await makeGroup();
  await mustWork(remove(gone, "Rafi", await join(gone, "Rafi")));
  await changesNothing(gone, async () => {
    assertError(await send(gone), 400, "PERSON_NOT_IN_GROUP");
  });

  const stays = await makeGroup();
  const rafi = await join(stays, "Rafi");
  await mustWork(send(stays));
  await changesNothing(stays, async () => {
    assertError(await remove(stays, "Rafi", rafi), 409, "BALANCE_NOT_ZERO", "You still owe ৳3.");
  });
});

test("a request that was on its way when I left changes nothing", async (t) => {
  // requireMember lets the request in. Then I leave, and only after that the request goes on.
  const group = await makeGroup();
  const rafi = await join(group, "Rafi");
  const bill = await billFor(group, "Rafi", 900, ["Rafi"], rafi);
  await mustWork(remove(group, "Sadia"));
  const requests = [
    () => call("POST", `${group.path}/members`, { cookie: rafi, body: { name: "New" } }),
    () => call("DELETE", `${group.path}/expenses/${bill.id}`, { cookie: rafi }),
    () => rename(group, "Rafi", "New", rafi),
    () => call("GET", group.path, { cookie: rafi }),
    () => call("GET", `${group.path}/expenses/${bill.id}`, { cookie: rafi }),
  ];
  const findById = Group.findById;
  const mock = t.mock.method(Group, "findById");
  for (const run of requests) {
    await mustWork(joinWith(group, rafi, { comeBack: true }));
    mock.mock.mockImplementationOnce(async function (id) {
      const found = await findById.call(this, id);
      await mustWork(remove(group, "Rafi"));
      return found;
    }, mock.mock.callCount());
    assertError(await run(), 404, "GROUP_NOT_FOUND");
  }
  assert.equal((await memberOf(group, "Rafi")).name, "Rafi");
  assert.equal((await readGroup(group)).expenses.length, 1);
});

test("leave and join again at the same moment, and two owners: always one good owner", async (t) => {
  const counts = {};
  for (let i = 0; i < 20; i++) {
    await RateLimit.deleteMany(); // only 60 people can join from one address in one hour
    const group = await makeGroup();
    const rafi = await join(group, "Rafi");
    const sadia = await join(group, "Sadia");
    // The owner leaves twice with different new owners, one of them leaves too, and comes back.
    const results = await Promise.all([
      remove(group, "Naimul", group.cookie, "Rafi"),
      sleep(i % 3).then(() => remove(group, "Naimul", group.cookie, "Sadia")),
      sleep(i % 5).then(() => remove(group, "Rafi", rafi, "Sadia")),
      sleep((i % 4) * 4).then(() => joinWith(group, group.cookie, { comeBack: true })),
      sleep((i % 7) * 3).then(() => joinWith(group, rafi, { comeBack: true })),
    ]);
    for (const res of results) {
      assert.ok([200, 404, 409].includes(res.status), res.text);
      const code = res.data.error?.code || "OK";
      counts[code] = (counts[code] || 0) + 1;
    }
    await checkRules(group, sadia);
    assert.equal(await Member.countDocuments({ groupId: group.id }), 3);
  }
  t.diagnostic(JSON.stringify(counts));
});

test("disconnect while the group is deleted: a clean 404", async (t) => {
  const group = await makeGroup();
  await join(group, "Rafi");
  const findById = Group.findById;
  t.mock.method(Group, "findById").mock.mockImplementationOnce(async function (id) {
    const found = await findById.call(this, id);
    await Group.deleteOne({ _id: id });
    return found;
  });
  const res = await call("POST", `${memberPath(group, "Rafi")}/disconnect`, { cookie: group.cookie });
  assertError(res, 404, "GROUP_NOT_FOUND");
});

// ---------- Many random groups ----------

test("300 random groups: who left is always at 0, and all balances add up to 0", async (t) => {
  const users = [];
  for (let i = 0; i < 3; i++) users.push((await signInTestUser()).cookie);
  const counts = {};
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  async function playOneGroup() {
    const names = ["Naimul", "Rafi", "Sadia", "Tanvir", "Nusrat"];
    const body = { name: "Trip", myName: "Naimul", people: names.slice(1) };
    const { group: made, members } = await must("POST", "/groups", users[0], body);
    const path = `/groups/${made.id}`;
    const { token } = await must("GET", `${path}/link`, users[0]);
    const ids = Object.fromEntries(members.map((member) => [member.name, member.id]));
    const group = { id: made.id, path, token, ids };
    await must("POST", `/join/${token}`, users[1], { memberId: ids.Rafi });
    await must("POST", `/join/${token}`, users[2], { memberId: ids.Sadia });
    const cookies = { [ids.Naimul]: users[0], [ids.Rafi]: users[1], [ids.Sadia]: users[2] };
    const send = (method, address, cookie, sent) =>
      call(method, path + address, { cookie, body: sent });
    const count = (what, res) => {
      assert.ok(res.status < 500, res.text);
      const key = `${what} ${res.data.error?.code || "OK"}`;
      counts[key] = (counts[key] || 0) + 1;
      return res;
    };

    let data = await readGroup(group, users[0]);
    for (let step = 0; step < 12; step++) {
      const owner = data.group.ownerMemberId;
      const active = data.members.map(({ id }) => id);
      const everybody = Object.values(ids);
      const me = cookies[owner];
      const somebody = pick(active);
      const action = pick(["bill", "bill", "pay", "square", "square", "answer", "change", "leave", "leave", "back"]);

      if (action === "bill") {
        const amount = 1 + Math.floor(Math.random() * 90000);
        const people = active.filter((id) => id === somebody || Math.random() < 0.5);
        const bill = { ...billBody(group, "Naimul", amount), payers: [{ memberId: pick(active), amount }] };
        const sent = { ...bill, people: people.map((memberId) => ({ memberId })) };
        count("bill", await send("POST", "/expenses", me, sent));
      }
      if (action === "pay" && active.length > 1) {
        const to = pick(active.filter((id) => id !== somebody));
        const sent = { ...paymentBody(group, "Rafi", "Sadia", 500), from: somebody, to };
        count("pay", await send("POST", "/settlements", me, sent));
      }
      if (action === "square") {
        // Everybody pays what the app suggests, and who has joined says "yes".
        for (const { from, to, amount } of data.suggestedPayments) {
          const sent = { ...paymentBody(group, "Rafi", "Sadia", amount), from, to };
          const { payment } = (await send("POST", "/settlements", me, sent)).data;
          if (cookies[to]) await send("POST", `/settlements/${payment.id}/confirm`, cookies[to]);
        }
      }
      if (action === "answer" && data.payments.length > 0) {
        const payment = pick(data.payments);
        const cookie = cookies[pick([payment.from, payment.to])] || me;
        const what = pick(["confirm", "reject", "cancel"]);
        count("answer", await send("POST", `/settlements/${payment.id}/${what}`, cookie));
      }
      if (action === "change") {
        const bill = pick([...data.expenses, ...data.deletedExpenses]);
        if (bill) {
          const isDeleted = !data.expenses.includes(bill);
          const address = `/expenses/${bill.id}${isDeleted ? "/restore" : ""}`;
          count("change", await send(isDeleted ? "POST" : "DELETE", address, me));
        }
      }
      if (action === "leave") {
        const newOwnerId = pick(active.filter((id) => cookies[id] && id !== owner)) || owner;
        const cookie = cookies[somebody] && Math.random() < 0.5 ? cookies[somebody] : me;
        const res = count("leave", await send("DELETE", `/members/${somebody}`, cookie, { newOwnerId }));
        // The same rules, calculated here in another way.
        const { amount } = data.balances.find((row) => row.memberId === somebody);
        const mustWait = data.payments.some(
          ({ status, from, to }) =>
            status === "pending" &&
            [from, to].includes(somebody) &&
            cookies[to] &&
            active.includes(from) &&
            active.includes(to),
        );
        const nobodyElse = somebody === owner && newOwnerId === owner;
        assert.equal(res.status === 200, amount === 0 && !mustWait && !nobodyElse, res.text);
      }
      if (action === "back") {
        const gone = pick(everybody.filter((id) => !active.includes(id)));
        if (gone && cookies[gone]) {
          const sent = { cookie: cookies[gone], body: { comeBack: true } };
          count("back", await call("POST", `/join/${token}`, sent));
        } else if (gone) {
          count("bring back", await send("POST", `/members/${gone}/bring-back`, me));
        }
      }

      const ownerNow = String((await Group.findById(group.id).lean()).ownerMemberId);
      data = await checkRules(group, cookies[ownerNow]);
    }
  }

  // Ten at a time, so the test is faster.
  for (let i = 0; i < 300; i += 10) {
    await RateLimit.deleteMany();
    await Promise.all(Array.from({ length: 10 }, playOneGroup));
  }
  t.diagnostic(JSON.stringify(counts));
  // Each of these happens about 20 times or more, so 0 means that the test is broken.
  assert.ok(counts["leave OK"] > 0 && counts["back OK"] > 0 && counts["change PERSON_LEFT"] > 0);
});
