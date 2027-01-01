const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { startTestServer, signInTestUser, WEB_URL } = require("../testHelpers/startTestServer");
const { splitAmount } = require("../src/lib/money");
const Activity = require("../src/models/Activity");
const Expense = require("../src/models/Expense");
const Group = require("../src/models/Group");
const Member = require("../src/models/Member");
const Settlement = require("../src/models/Settlement");

const testServer = startTestServer();

// ---------- Small helpers ----------

const taka = (amount) => amount * 100; // the code uses poisha
const newId = () => crypto.randomUUID();
const random = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const pick = (list) => list[random(0, list.length - 1)];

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
  // The user only knows the word "payment", and nobody ever needs the requestId.
  assert.doesNotMatch(text.replace(/requestId\./g, ""), /settlement|requestId/i);
  return { status: res.status, text, data: JSON.parse(text) };
}

// A new group from a new owner. `ids` has the member id of every name, `cookies` the cookie of
// everybody who has joined. Everybody joins, only the people in `notJoined` do not.
async function makeGroup(names = ["You", "Rafi", "Sadia"], { notJoined = [] } = {}) {
  const { cookie } = await signInTestUser();
  const [myName, ...people] = names;
  const body = { name: "Cox's Bazar", myName, people };
  const res = await call("POST", "/groups", { cookie, body });
  assert.equal(res.status, 201, res.text);
  const ids = Object.fromEntries(res.data.members.map(({ id, name }) => [name, id]));
  const group = { id: res.data.group.id, ids, cookies: { [myName]: cookie } };
  for (const name of people) if (!notJoined.includes(name)) await joinAs(group, name);
  return group;
}

// Connect a user to a name in the group. Without `user` it is a new one.
async function joinAs(group, name, user) {
  user ||= await signInTestUser();
  await Member.updateOne({ _id: group.ids[name] }, { userId: user.user._id });
  group.cookies[name] = user.cookie;
}

// Add a bill with an equal split between `names`. The first person of the group adds it.
async function addBill(group, paidBy, amount, names = Object.keys(group.ids)) {
  const body = {
    requestId: newId(),
    title: "Dinner",
    date: "2026-12-28",
    amount: taka(amount),
    payers: [{ memberId: group.ids[paidBy], amount: taka(amount) }],
    splitType: "equal",
    people: names.map((name) => ({ memberId: group.ids[name] })),
  };
  const cookie = Object.values(group.cookies)[0];
  const res = await call("POST", `/groups/${group.id}/expenses`, { cookie, body });
  assert.equal(res.status, 201, res.text);
  return { ...res.data.expense, body };
}

// The body of a payment.
const makePayment = (group, from, to, amount, changes = {}) => ({
  requestId: newId(),
  from: group.ids[from],
  to: group.ids[to],
  amount: taka(amount),
  method: "bkash",
  paidOn: "2026-12-29",
  ...changes,
});

// `who` is the name of the person who sends the request.
const post = (group, who, body) =>
  call("POST", `/groups/${group.id}/settlements`, { cookie: group.cookies[who], body });
const change = (group, who, id, action) =>
  call("POST", `/groups/${group.id}/settlements/${id}/${action}`, { cookie: group.cookies[who] });

// Record a payment that must work. Gives back the payment from the answer.
async function pay(group, who, ...payment) {
  const res = await post(group, who, makePayment(group, ...payment));
  assert.equal(res.status, 201, res.text);
  return res.data.payment;
}

async function mustChange(group, who, id, action) {
  const res = await change(group, who, id, action);
  assert.equal(res.status, 200, res.text);
  return res.data.payment;
}

async function read(group, who = Object.keys(group.cookies)[0]) {
  const res = await call("GET", `/groups/${group.id}`, { cookie: group.cookies[who] });
  assert.equal(res.status, 200, res.text);
  return res.data;
}

// What Home shows about this group.
async function home(group, who) {
  const res = await call("GET", "/groups", { cookie: group.cookies[who] });
  assert.equal(res.status, 200, res.text);
  return { ...res.data, ...res.data.groups.find(({ id }) => id === group.id) };
}

// The balances in taka: { You: 200, Rafi: -100, Sadia: -100 }. Together they are always 0.
async function balancesOf(group) {
  const { balances } = await read(group);
  assert.equal(balances.reduce((total, row) => total + row.amount, 0), 0);
  return Object.fromEntries(
    Object.keys(group.ids).map((name, i) => [name, balances[i].amount / 100]),
  );
}

// The suggested payments in taka: ["Nusrat > Rafi 4920"]
async function suggestionsOf(group) {
  const nameOf = Object.fromEntries(Object.entries(group.ids).map(([name, id]) => [id, name]));
  return (await read(group)).suggestedPayments.map(
    ({ from, to, amount }) => `${nameOf[from]} > ${nameOf[to]} ${amount / 100}`,
  );
}

function assertError(res, status, code) {
  assert.equal(res.status, status, res.text);
  assert.equal(res.data.error.code, code);
  assert.ok(res.data.error.message);
}

// Everything that can change in one group. Compare it before and after.
async function snapshot(group) {
  return JSON.stringify([
    (await Group.findById(group.id)).version,
    await Settlement.find({ groupId: group.id }).sort({ _id: 1 }),
    await Activity.countDocuments({ groupId: group.id }),
  ]);
}

// A payment for the database, with any status and without the rules of the API.
const makeSaved = (group, from, to, status, recordedBy, fields = {}) => ({
  groupId: group.id,
  from: group.ids[from],
  to: group.ids[to],
  amount: taka(50),
  method: "cash",
  paidOn: "2026-12-29",
  status,
  recordedBy: group.ids[recordedBy],
  requestId: newId(),
  ...fields,
});
const savePayment = (...payment) => Settlement.create(makeSaved(...payment));

// ---------- The worked example of the plan ----------

test("worked example: the four suggested payments bring everybody to 0", async () => {
  const everyone = ["You", "Rafi", "Sadia", "Tanvir", "Nusrat"];
  const group = await makeGroup(everyone);
  await addBill(group, "You", 6500);
  await addBill(group, "Rafi", 12000);
  await addBill(group, "Tanvir", 1600, ["You", "Rafi", "Sadia", "Tanvir"]);
  await addBill(group, "Sadia", 4850);
  await addBill(group, "You", 1250);

  assert.deepEqual(await suggestionsOf(group), [
    "Nusrat > Rafi 4920",
    "Tanvir > You 2430",
    "Tanvir > Rafi 1290",
    "Sadia > Rafi 470",
  ]);

  await pay(group, "Nusrat", "Nusrat", "Rafi", 4920);
  const after = { You: 2430, Rafi: 1760, Sadia: -470, Tanvir: -3720, Nusrat: 0 };
  assert.deepEqual(await balancesOf(group), after);
  const left = ["Tanvir > You 2430", "Tanvir > Rafi 1290", "Sadia > Rafi 470"];
  assert.deepEqual((await suggestionsOf(group)).sort(), left.sort());

  await pay(group, "Tanvir", "Tanvir", "You", 2430);
  await pay(group, "Tanvir", "Tanvir", "Rafi", 1290);
  await pay(group, "Sadia", "Sadia", "Rafi", 470);
  assert.deepEqual(await balancesOf(group), { You: 0, Rafi: 0, Sadia: 0, Tanvir: 0, Nusrat: 0 });
  assert.deepEqual(await suggestionsOf(group), []);

  // All balances are 0, but it is All square only after the last receiver said yes.
  assert.equal((await home(group, "Rafi")).toConfirm, 3);
  assert.equal((await home(group, "You")).toConfirm, 1);
  for (const { id, to } of (await read(group)).payments) {
    assert.equal((await read(group)).isAllSquare, false);
    await mustChange(group, to === group.ids.You ? "You" : "Rafi", id, "confirm");
  }
  assert.equal((await read(group)).isAllSquare, true);
  assert.equal((await home(group, "Rafi")).toConfirm, 0);
});

// ---------- Recording and reading ----------

test("the payer records a payment, and we read it back", async () => {
  const group = await makeGroup();
  const { You, Rafi } = group.ids;
  const body = makePayment(group, "Rafi", "You", 100, { note: "  for the bus  " });
  const res = await post(group, "Rafi", body);
  assert.equal(res.status, 201, res.text);
  const { payment } = res.data;
  assert.deepEqual(payment, {
    id: payment.id,
    from: Rafi,
    to: You,
    amount: 10000,
    method: "bkash",
    paidOn: "2026-12-29",
    note: "for the bus",
    status: "pending",
    recordedBy: Rafi,
    confirmedBy: null,
    confirmedAt: null,
    createdAt: payment.createdAt,
    canConfirm: false,
    canCancel: true,
  });
  assert.deepEqual((await read(group, "Rafi")).payments, [payment]);

  // The receiver and somebody else see the same payment, but with other buttons.
  const forYou = { ...payment, canConfirm: true, canCancel: false };
  assert.deepEqual((await read(group, "You")).payments, [forYou]);
  const forSadia = { ...payment, canConfirm: false, canCancel: false };
  assert.deepEqual((await read(group, "Sadia")).payments, [forSadia]);

  const [activity, ...more] = await Activity.find({ groupId: group.id, targetId: payment.id });
  assert.equal(more.length, 0);
  assert.equal(activity.type, "payment_recorded");
  assert.equal(String(activity.actorMemberId), Rafi);
  assert.equal(activity.after.amount, 10000);
  assert.equal(activity.after.status, "pending");
  assert.equal((await read(group)).group.version, 2);
});

test("confirm, then cancel: each time one new version and one line with before and after", async () => {
  const group = await makeGroup();
  const { id } = await pay(group, "Rafi", "Rafi", "You", 100);

  const confirmed = await mustChange(group, "You", id, "confirm");
  assert.equal(confirmed.status, "confirmed");
  assert.equal(confirmed.confirmedBy, group.ids.You);
  assert.ok(Math.abs(Date.now() - new Date(confirmed.confirmedAt)) < 60000);
  assert.deepEqual([confirmed.canConfirm, confirmed.canCancel], [false, true]);
  assert.equal((await mustChange(group, "You", id, "cancel")).status, "cancelled");

  const lines = await Activity.find({ groupId: group.id, targetId: id }).sort({ _id: 1 });
  assert.deepEqual(
    lines.map(({ type, before, after }) => [type, before?.status, after.status]),
    [
      ["payment_recorded", undefined, "pending"],
      ["payment_confirmed", "pending", "confirmed"],
      ["payment_cancelled", "confirmed", "cancelled"],
    ],
  );
  assert.equal((await Group.findById(group.id)).version, 4); // record, confirm, cancel
});

test("the list: newest day first, then newest added first, and no cancelled ones", async () => {
  const group = await makeGroup();
  const add = (status, note, paidOn = "2026-12-29") =>
    savePayment(group, "Rafi", "You", status, "Rafi", { note, paidOn });
  await add("pending", "old day", "2026-12-01");
  await add("confirmed", "first");
  await add("cancelled", "cancelled");
  await add("rejected", "second");
  await add("pending", "middle", "2026-12-15");
  const notes = (await read(group)).payments.map((payment) => payment.note);
  assert.deepEqual(notes, ["second", "first", "middle", "old day"]);
});

test("the model refuses decimals", async () => {
  const group = await makeGroup();
  const save = savePayment(group, "Rafi", "You", "pending", "Rafi", { amount: 100.5 });
  await assert.rejects(save, /whole poisha/);
});

// ---------- Which payments count ----------

test("pending and confirmed count, rejected and cancelled do not", async () => {
  const group = await makeGroup();
  await addBill(group, "You", 300);
  const before = { You: 200, Rafi: -100, Sadia: -100 };
  const paid = { You: 100, Rafi: 0, Sadia: -100 };

  const first = await pay(group, "Rafi", "Rafi", "You", 100);
  assert.deepEqual(await balancesOf(group), paid);
  assert.deepEqual(await suggestionsOf(group), ["Sadia > You 100"]); // Rafi must not pay twice
  await mustChange(group, "You", first.id, "confirm");
  assert.deepEqual(await balancesOf(group), paid);
  await mustChange(group, "You", first.id, "cancel");
  assert.deepEqual(await balancesOf(group), before);

  const second = await pay(group, "Rafi", "Rafi", "You", 100);
  await mustChange(group, "You", second.id, "reject");
  assert.deepEqual(await balancesOf(group), before);
  const third = await pay(group, "Rafi", "Rafi", "You", 100);
  assert.deepEqual(await balancesOf(group), paid);
  await mustChange(group, "Rafi", third.id, "cancel");
  assert.deepEqual(await balancesOf(group), before);
});

test("a part payment, and paying too much", async () => {
  const group = await makeGroup();
  await addBill(group, "You", 300);
  await pay(group, "Rafi", "Rafi", "You", 40);
  assert.deepEqual(await balancesOf(group), { You: 160, Rafi: -60, Sadia: -100 });
  assert.deepEqual((await suggestionsOf(group)).sort(), ["Rafi > You 60", "Sadia > You 100"]);

  await pay(group, "Rafi", "Rafi", "You", 90); // 30 too much, so now Rafi gets money
  assert.deepEqual(await balancesOf(group), { You: 70, Rafi: 30, Sadia: -100 });
  assert.deepEqual((await suggestionsOf(group)).sort(), ["Sadia > Rafi 30", "Sadia > You 70"]);
});

test("a bill that changes after a payment", async () => {
  const group = await makeGroup(["You", "Rafi"]);
  const bill = await addBill(group, "You", 200);
  const payment = await pay(group, "You", "Rafi", "You", 100); // the receiver records it
  assert.equal((await read(group)).isAllSquare, true);

  const path = `/groups/${group.id}/expenses/${bill.id}`;
  const cookie = group.cookies.You;
  const amount = taka(300);
  const payers = [{ memberId: group.ids.You, amount }];
  const edit = { ...bill.body, version: 1, amount, payers };
  assert.equal((await call("PATCH", path, { cookie, body: edit })).status, 200);
  assert.deepEqual(await balancesOf(group), { You: 50, Rafi: -50 });
  assert.deepEqual(await suggestionsOf(group), ["Rafi > You 50"]);
  assert.equal((await read(group)).isAllSquare, false);

  // Without the bill, Rafi has paid for nothing and must get the money back.
  assert.equal((await call("DELETE", path, { cookie })).status, 200);
  assert.deepEqual(await balancesOf(group), { You: -100, Rafi: 100 });
  assert.deepEqual(await suggestionsOf(group), ["You > Rafi 100"]);
  assert.equal((await read(group)).payments[0].id, payment.id); // the payment did not change
});

test("All square needs at least one bill", async () => {
  const group = await makeGroup(["You", "Rafi"]);
  const isAllSquare = async () => (await read(group)).isAllSquare;
  assert.equal(await isAllSquare(), false);
  await pay(group, "You", "Rafi", "You", 10);
  await pay(group, "Rafi", "You", "Rafi", 10);
  assert.deepEqual(await balancesOf(group), { You: 0, Rafi: 0 });
  assert.equal(await isAllSquare(), false);
  await addBill(group, "You", 10, ["You"]); // only for me, so nobody owes anything
  assert.equal(await isAllSquare(), true);
});

test("Home: the payments are in my balance and in the two sums", async () => {
  const group = await makeGroup();
  await addBill(group, "You", 300);
  const { id } = await pay(group, "Rafi", "Rafi", "You", 100);

  const you = await home(group, "You");
  assert.deepEqual([you.myBalance, you.youGet, you.youOwe, you.toConfirm], [taka(100), taka(100), 0, 1]);
  const rafi = await home(group, "Rafi");
  assert.deepEqual([rafi.myBalance, rafi.youGet, rafi.youOwe, rafi.toConfirm], [0, 0, 0, 0]);
  const sadia = await home(group, "Sadia");
  assert.deepEqual([sadia.youOwe, sadia.toConfirm], [taka(100), 0]);

  await mustChange(group, "You", id, "reject");
  const after = await home(group, "You");
  assert.deepEqual([after.myBalance, after.youGet, after.toConfirm], [taka(200), taka(200), 0]);
  assert.equal((await home(group, "Rafi")).youOwe, taka(100));
});

test("Home asks for the payments of all groups with one query, before the members", async (t) => {
  const user = await signInTestUser();
  for (let i = 0; i < 3; i += 1) {
    const group = await makeGroup(["Rafi", "You"], { notJoined: ["You"] });
    await joinAs(group, "You", user);
    await pay(group, "Rafi", "Rafi", "You", 100);
  }
  const queries = [];
  for (const [name, model] of Object.entries({ Expense, Settlement, Member })) {
    const find = model.find.bind(model);
    t.mock.method(model, "find", (...args) => {
      queries.push(name);
      return find(...args);
    });
  }
  const { data } = await call("GET", "/groups", { cookie: user.cookie });
  assert.deepEqual(data.groups.map((group) => group.toConfirm), [1, 1, 1]);
  assert.equal(data.youOwe, taka(300));
  // The first one finds my own names, and the second one my merged names, at the same time as the
  // bills. The last one finds everybody in my groups.
  assert.deepEqual(queries, ["Member", "Expense", "Member", "Settlement", "Member"]);
});

// ---------- Who may do what ----------

test("who can record a payment, and which status it gets", async () => {
  const group = await makeGroup(["Owner", "Payer", "Receiver", "Other"]);
  const cases = [
    ["Owner", "Payer", "Receiver", "pending"],
    ["Payer", "Payer", "Receiver", "pending"],
    ["Receiver", "Payer", "Receiver", "confirmed"],
    ["Other", "Payer", "Receiver", "NOT_ALLOWED"],
    ["Owner", "Owner", "Receiver", "pending"], // the owner is the payer
    ["Owner", "Payer", "Owner", "confirmed"], // the owner is the receiver
  ];
  for (const [who, from, to, expected] of cases) {
    const before = await snapshot(group);
    const res = await post(group, who, makePayment(group, from, to, 10));
    if (expected === "NOT_ALLOWED") {
      assertError(res, 403, "NOT_ALLOWED");
      assert.equal(await snapshot(group), before);
      continue;
    }
    assert.equal(res.status, 201, res.text);
    const { payment } = res.data;
    assert.deepEqual([payment.status, payment.recordedBy], [expected, group.ids[who]]);
    assert.equal(payment.confirmedBy, expected === "confirmed" ? group.ids[who] : null);
    assert.equal(payment.confirmedAt !== null, expected === "confirmed");
    // The history shows who recorded it.
    const lines = await Activity.find({ groupId: group.id, targetId: payment.id });
    assert.deepEqual(lines.map((line) => String(line.actorMemberId)), [group.ids[who]]);
  }

  // The browser cannot choose the status or another recorder.
  const trick = { status: "confirmed", recordedBy: group.ids.Receiver, confirmedBy: group.ids.Receiver };
  const res = await post(group, "Payer", makePayment(group, "Payer", "Receiver", 10, trick));
  assert.equal(res.data.payment.status, "pending");
  assert.deepEqual([res.data.payment.recordedBy, res.data.payment.confirmedBy], [group.ids.Payer, null]);
});

test("every status with every action, for every person", async () => {
  const group = await makeGroup(["Owner", "Payer", "Receiver", "Other"]);
  group.cookies.Stranger = (await signInTestUser()).cookie;

  // "ok": the payment changes. "same": 200, and nothing changes. 409: it was changed before.
  // Who is not in a row gets 403. "Recorder" is the owner, who recorded the payment.
  const table = {
    pending: {
      confirm: { Receiver: "ok" },
      reject: { Receiver: "ok" },
      cancel: { Payer: "ok", Recorder: "ok" },
    },
    confirmed: {
      confirm: { Receiver: "same" },
      reject: { Receiver: 409 },
      cancel: { Receiver: "ok", Payer: 409, Recorder: 409 },
    },
    rejected: {
      confirm: { Receiver: 409 },
      reject: { Receiver: "same" },
      cancel: { Receiver: 409, Payer: 409, Recorder: 409 },
    },
    cancelled: {
      confirm: { Receiver: 409 },
      reject: { Receiver: 409 },
      cancel: { Receiver: "same", Payer: "same", Recorder: "same" },
    },
  };
  const newStatus = { confirm: "confirmed", reject: "rejected", cancel: "cancelled" };

  for (const recordedBy of ["Owner", "Payer"]) {
    for (const [status, actions] of Object.entries(table)) {
      for (const [action, row] of Object.entries(actions)) {
        for (const who of ["Owner", "Payer", "Receiver", "Other", "Stranger"]) {
          const isRecorder = who === "Owner" && recordedBy === "Owner";
          const expected = row[isRecorder ? "Recorder" : who] ?? 403;
          const { id } = await savePayment(group, "Payer", "Receiver", status, recordedBy);
          const before = await snapshot(group);
          const label = `${who} wants to ${action} a ${status} payment, recorded by ${recordedBy}`;

          // The page shows a button only if it works. Cancelled payments are not on the page.
          if (who !== "Stranger" && status !== "cancelled") {
            const [mine] = (await read(group, who)).payments;
            const button = action === "cancel" ? mine.canCancel : mine.canConfirm;
            assert.equal(button, expected === "ok", label);
          }

          const res = await change(group, who, id, action);
          const saved = await Settlement.findById(id);
          if (expected === "ok") {
            assert.equal(res.status, 200, label);
            assert.equal(res.data.payment.status, newStatus[action], label);
            assert.equal(saved.status, newStatus[action], label);
            const [line, ...more] = await Activity.find({ groupId: group.id, targetId: id });
            assert.equal(more.length, 0, label);
            assert.equal(String(line.actorMemberId), group.ids[who], label);
          } else {
            assert.equal(await snapshot(group), before, label); // nothing changes
            if (expected === "same") {
              assert.equal(res.status, 200, label);
              assert.equal(res.data.payment.status, status, label);
            } else if (who === "Stranger") {
              assertError(res, 404, "GROUP_NOT_FOUND");
            } else if (expected === 409) {
              assertError(res, 409, "PAYMENT_CHANGED");
              assert.equal(res.data.payment.id, id, label);
              assert.equal(res.data.payment.status, status, label);
            } else {
              assert.equal(res.status, 403, label);
              assertError(res, 403, "NOT_ALLOWED");
              assert.equal(res.data.payment, undefined, label);
            }
          }
          await Settlement.deleteOne({ _id: id }); // so the group stays small
        }
      }
    }
  }
});

test("strangers, signed out and a wrong Origin", async () => {
  const group = await makeGroup();
  const stranger = await signInTestUser();
  const { id } = await pay(group, "Rafi", "Rafi", "You", 100);
  const before = await snapshot(group);
  const path = `/groups/${group.id}/settlements`;
  const requests = [
    [path, makePayment(group, "Rafi", "You", 100)],
    [`${path}/${id}/confirm`],
    [`${path}/${id}/reject`],
    [`${path}/${id}/cancel`],
  ];
  for (const [url, body] of requests) {
    const { cookie } = stranger;
    assertError(await call("POST", url, { cookie, body }), 404, "GROUP_NOT_FOUND");
    assertError(await call("POST", url, { body }), 401, "NOT_SIGNED_IN");
    const headers = { Origin: "https://evil.example" };
    const wrongOrigin = { cookie: group.cookies.You, body, headers };
    assertError(await call("POST", url, wrongOrigin), 403, "BAD_ORIGIN");
  }
  assert.equal(await snapshot(group), before);
});

test("nobody can see or change a payment of another group", async () => {
  // The same user is the receiver in both groups.
  const me = await signInTestUser();
  const [group, otherGroup] = [await makeGroup(), await makeGroup()];
  await joinAs(group, "Sadia", me);
  await joinAs(otherGroup, "Sadia", me);
  const { id } = await pay(otherGroup, "Rafi", "Rafi", "Sadia", 100);
  const before = [await snapshot(group), await snapshot(otherGroup)];

  assert.deepEqual((await read(group, "Sadia")).payments, []);
  assert.equal((await home(group, "Sadia")).toConfirm, 0);
  assert.equal((await home(otherGroup, "Sadia")).toConfirm, 1);
  for (const wrongId of [id, "abc", group.id]) {
    for (const action of ["confirm", "reject", "cancel"]) {
      assertError(await change(group, "Sadia", wrongId, action), 404, "PAYMENT_NOT_FOUND");
    }
  }
  assert.deepEqual([await snapshot(group), await snapshot(otherGroup)], before);

  // The same requestId in two groups is not the same payment.
  const requestId = newId();
  for (const one of [group, otherGroup]) {
    const res = await post(one, "Rafi", makePayment(one, "Rafi", "You", 5, { requestId }));
    assert.equal(res.status, 201, res.text);
  }
});

// ---------- People who have not joined ----------

test("the receiver has not joined: pending, still All square, and confirmed after joining", async () => {
  const group = await makeGroup(["You", "Rafi"], { notJoined: ["Rafi"] });
  await addBill(group, "Rafi", 200);
  const { id, status } = await pay(group, "You", "You", "Rafi", 100);
  assert.equal(status, "pending");
  assert.equal((await read(group)).isAllSquare, true); // nobody is there to answer

  // The owner cannot answer for Rafi.
  assert.deepEqual((await read(group)).payments[0].canConfirm, false);
  assertError(await change(group, "You", id, "confirm"), 403, "NOT_ALLOWED");
  assertError(await change(group, "You", id, "reject"), 403, "NOT_ALLOWED");

  // Rafi opens the invite link and picks the name.
  const { cookie } = await signInTestUser();
  const { inviteToken } = await Group.findById(group.id);
  const joined = await call("POST", `/join/${inviteToken}`, { cookie, body: { memberId: group.ids.Rafi } });
  assert.equal(joined.status, 200, joined.text);
  group.cookies.Rafi = cookie;

  assert.equal((await read(group)).isAllSquare, false); // now we wait for Rafi
  assert.equal((await home(group, "Rafi")).toConfirm, 1);
  assert.equal((await mustChange(group, "Rafi", id, "confirm")).status, "confirmed");
  assert.equal((await read(group)).isAllSquare, true);
});

test("the payer has not joined: the owner or the receiver records it", async () => {
  const group = await makeGroup(["You", "Rafi", "Sadia"], { notJoined: ["Rafi"] });
  const byOwner = await pay(group, "You", "Rafi", "Sadia", 10);
  assert.deepEqual([byOwner.status, byOwner.recordedBy], ["pending", group.ids.You]);
  const byReceiver = await pay(group, "Sadia", "Rafi", "Sadia", 10);
  assert.deepEqual([byReceiver.status, byReceiver.recordedBy], ["confirmed", group.ids.Sadia]);
  // The owner recorded the first one by mistake and takes it back.
  assert.equal((await mustChange(group, "You", byOwner.id, "cancel")).status, "cancelled");
});

// ---------- Wrong input ----------

test("bad input gives 400 and nothing changes", async () => {
  const group = await makeGroup();
  const before = await snapshot(group);
  const { Rafi } = group.ids;
  const wrong = [
    { requestId: "abc" },
    { requestId: undefined },
    { from: undefined },
    { to: 5 },
    { to: Rafi }, // Rafi pays Rafi
    { amount: 0 },
    { amount: -100 },
    { amount: 100.5 },
    { amount: "100" },
    { amount: 1000000001 },
    { amount: undefined },
    { method: "bitcoin" },
    { method: undefined },
    { paidOn: "2026-02-30" },
    { paidOn: "2026-12-29T10:00:00Z" },
    { paidOn: undefined },
    { note: "a".repeat(201) },
    { note: 5 },
  ];
  for (const changes of wrong) {
    const res = await post(group, "Rafi", makePayment(group, "Rafi", "You", 100, changes));
    assertError(res, 400, "INVALID_INPUT");
  }
  assertError(await post(group, "Rafi"), 400, "INVALID_INPUT"); // no body
  assertError(await post(group, "Rafi", []), 400, "INVALID_INPUT");
  assert.equal(await snapshot(group), before);
});

test("the smallest and the biggest amount, every method, and the longest note work", async () => {
  const group = await makeGroup();
  for (const amount of [1, 1000000000]) {
    const res = await post(group, "Rafi", makePayment(group, "Rafi", "You", 0, { amount }));
    assert.equal(res.data.payment.amount, amount);
  }
  for (const method of ["cash", "bkash", "nagad", "card", "bank"]) {
    const changes = { method, note: "ক".repeat(200) };
    const payment = await pay(group, "Rafi", "Rafi", "You", 1, changes);
    assert.deepEqual([payment.method, payment.note], [method, changes.note]);
  }
});

test("people who are not active members: PERSON_NOT_IN_GROUP", async () => {
  const group = await makeGroup(["You", "Rafi", "Sadia"]);
  const otherGroup = await makeGroup();
  await Member.updateOne({ _id: group.ids.Sadia }, { status: "left" });
  const before = await snapshot(group);
  for (const wrongId of [otherGroup.ids.Rafi, group.ids.Sadia, "abc", newId()]) {
    const toWrong = makePayment(group, "You", "Rafi", 10, { to: wrongId });
    assertError(await post(group, "You", toWrong), 400, "PERSON_NOT_IN_GROUP");
    const fromWrong = makePayment(group, "You", "Rafi", 10, { from: wrongId });
    assertError(await post(group, "You", fromWrong), 400, "PERSON_NOT_IN_GROUP");
  }
  assert.equal(await snapshot(group), before);
});

// ---------- The same request twice, and two at the same moment ----------

test("the same requestId again: the saved payment, or ALREADY_SAVED if it is different", async () => {
  const group = await makeGroup();
  const body = makePayment(group, "Rafi", "You", 100, { note: "bus" });
  const first = await post(group, "Rafi", body);
  assert.equal(first.status, 201);
  const before = await snapshot(group);
  const again = await post(group, "Rafi", body);
  assert.equal(again.status, 200);
  assert.deepEqual(again.data, first.data);

  const changes = [
    { amount: 1 },
    { to: group.ids.Sadia },
    { method: "cash" },
    { paidOn: "2026-12-28" },
    { note: "" },
  ];
  for (const change of changes) {
    const res = await post(group, "Rafi", { ...body, ...change });
    assertError(res, 409, "ALREADY_SAVED");
    assert.deepEqual(res.data.payment, first.data.payment);
  }
  assert.equal(await snapshot(group), before);

  // Only the answer got lost, and before the next try the receiver confirmed it.
  await mustChange(group, "You", first.data.payment.id, "confirm");
  const late = await post(group, "Rafi", body);
  assert.deepEqual([late.status, late.data.payment.status], [200, "confirmed"]);
});

test("the same payment 20 times at the same moment: one payment, one line", async () => {
  const group = await makeGroup();
  await addBill(group, "You", 300);
  const body = makePayment(group, "Rafi", "You", 100);
  const all = await Promise.all(Array.from({ length: 20 }, () => post(group, "Rafi", body)));
  assert.deepEqual(all.map((res) => res.status).sort(), [...Array(19).fill(200), 201]);
  assert.equal(await Settlement.countDocuments({ groupId: group.id }), 1);
  assert.equal(await Activity.countDocuments({ groupId: group.id, type: "payment_recorded" }), 1);
  assert.deepEqual(await balancesOf(group), { You: 100, Rafi: 0, Sadia: -100 });
});

test("confirming 10 times at the same moment: one line in the history", async () => {
  const group = await makeGroup();
  const { id } = await pay(group, "Rafi", "Rafi", "You", 100);
  const all = await Promise.all(Array.from({ length: 10 }, () => change(group, "You", id, "confirm")));
  assert.deepEqual(all.map((res) => res.status), Array(10).fill(200));
  assert.equal(await Activity.countDocuments({ targetId: id, type: "payment_confirmed" }), 1);
});

test("two different answers at the same moment: only one wins, and the balance is right", async () => {
  const group = await makeGroup(["You", "Rafi"]);
  await addBill(group, "You", 200);
  for (let round = 0; round < 20; round += 1) {
    const { id } = await pay(group, "Rafi", "Rafi", "You", 100);
    const answer = round % 4 < 2 ? "confirm" : "reject";
    // Every second time the other request starts first.
    const requests = [["You", answer], ["Rafi", "cancel"]];
    if (round % 2 === 1) requests.reverse();
    const results = await Promise.all(requests.map(([who, action]) => change(group, who, id, action)));

    const [winner, ...others] = results.filter((res) => res.status === 200);
    const [loser] = results.filter((res) => res.status !== 200);
    assert.equal(others.length, 0);
    assertError(loser, 409, "PAYMENT_CHANGED");
    const { status } = await Settlement.findById(id);
    assert.equal(winner.data.payment.status, status);
    assert.equal(loser.data.payment.status, status); // the loser gets the newest payment
    assert.equal(await Activity.countDocuments({ targetId: id }), 2); // recorded, and one answer

    const isPaid = status === "confirmed";
    const expected = isPaid ? { You: 0, Rafi: 0 } : { You: 100, Rafi: -100 };
    assert.deepEqual(await balancesOf(group), expected);
    if (isPaid) await mustChange(group, "You", id, "cancel"); // ready for the next round
  }
});

// ---------- A closed group, and when saving fails ----------

test("a closed group: we can read the payments, but not change them", async () => {
  const group = await makeGroup();
  const body = makePayment(group, "Rafi", "You", 100);
  const { id } = (await post(group, "Rafi", body)).data.payment;
  await Group.updateOne({ _id: group.id }, { status: "closed" });
  const before = await snapshot(group);

  assertError(await post(group, "Rafi", makePayment(group, "Rafi", "You", 5)), 409, "GROUP_CLOSED");
  assertError(await change(group, "You", id, "confirm"), 409, "GROUP_CLOSED");
  assertError(await change(group, "You", id, "reject"), 409, "GROUP_CLOSED");
  assertError(await change(group, "Rafi", id, "cancel"), 409, "GROUP_CLOSED");
  // The payment was saved before the group closed, and only the answer got lost.
  assert.equal((await post(group, "Rafi", body)).status, 200);
  assert.equal(await snapshot(group), before);

  for (const who of ["You", "Rafi"]) {
    const [payment] = (await read(group, who)).payments;
    assert.deepEqual([payment.id, payment.canConfirm, payment.canCancel], [id, false, false]);
  }
  assert.equal((await home(group, "You")).toConfirm, 0); // I cannot answer now
});

test("saving fails in the middle: nothing changes", async (t) => {
  const group = await makeGroup();
  const { id } = await pay(group, "Rafi", "Rafi", "You", 100);
  const before = await snapshot(group);
  const requests = [
    () => post(group, "Rafi", makePayment(group, "Rafi", "You", 5)),
    () => change(group, "You", id, "confirm"),
    () => change(group, "You", id, "reject"),
    () => change(group, "Rafi", id, "cancel"),
  ];
  for (const request of requests) {
    t.mock.method(console, "error", () => {}); // keep the test output clean
    // The activity is the last step of every change.
    t.mock.method(Activity, "create").mock.mockImplementationOnce(async () => {
      throw new Error("the database stopped");
    });
    assertError(await request(), 500, "SERVER_ERROR");
    t.mock.restoreAll();
    assert.equal(await snapshot(group), before);
  }
});

// ---------- Random groups ----------

// One group with random bills, and payments in every status. The bills and payments go straight
// into the database, so this is fast. Then we read and pay everything through the API.
async function checkRandomGroup() {
  const names = ["A", "B", "C", "D", "E", "F", "G"].slice(0, random(2, 7));
  const group = await makeGroup(names, { notJoined: names }); // only the owner is here
  const byHand = Object.fromEntries(names.map((name) => [group.ids[name], 0]));
  const twoPeople = () => [...names].sort(() => Math.random() - 0.5).slice(0, 2);

  const bills = Array.from({ length: random(1, 6) }, (_, i) => {
    const amount = pick([taka(random(1, 5000)), random(1, 500000)]);
    const sharers = names.filter(() => Math.random() < 0.7);
    const people = (sharers.length > 0 ? sharers : names).map((name) => ({
      memberId: group.ids[name],
      weight: random(1, 3),
    }));
    const payer = group.ids[pick(names)];
    const splits = splitAmount(amount, people, i);
    byHand[payer] += amount;
    for (const split of splits) byHand[split.memberId] -= split.amount;
    return {
      groupId: group.id,
      title: "Random",
      date: "2026-12-28",
      amount,
      payers: [{ memberId: payer, amount }],
      splitType: "shares",
      splits,
      splitSeed: i,
      createdBy: payer,
      requestId: newId(),
    };
  });
  await Expense.insertMany(bills);

  const statuses = ["pending", "confirmed", "rejected", "cancelled"];
  const more = Array.from({ length: random(0, 4) }, () => pick(statuses));
  const payments = [...statuses, ...more].map((status) => {
    const [from, to] = twoPeople();
    const amount = random(1, 300000);
    if (status === "pending" || status === "confirmed") {
      byHand[group.ids[from]] += amount;
      byHand[group.ids[to]] -= amount;
    }
    return makeSaved(group, from, to, status, from, { amount });
  });
  await Settlement.insertMany(payments);

  const amountsOf = ({ balances }) =>
    Object.fromEntries(balances.map(({ memberId, amount }) => [memberId, amount]));
  const data = await read(group);
  assert.deepEqual(amountsOf(data), byHand);
  assert.equal(Object.values(byHand).reduce((total, amount) => total + amount, 0), 0);
  assert.ok(data.suggestedPayments.length < names.length); // never more than n - 1

  for (const { from, to, amount } of data.suggestedPayments) {
    const body = { requestId: newId(), from, to, amount, method: "cash", paidOn: "2026-12-29" };
    assert.equal((await post(group, names[0], body)).status, 201); // the owner records it
  }
  const after = await read(group);
  assert.ok(after.balances.every((row) => row.amount === 0));
  assert.deepEqual(after.suggestedPayments, []);
}

test("200 random groups: always 0 together, and everybody at 0 after the suggested payments", async () => {
  for (let i = 0; i < 20; i += 1) {
    await Promise.all(Array.from({ length: 10 }, checkRandomGroup));
  }
});
