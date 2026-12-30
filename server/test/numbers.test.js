const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { splitAmount, computeBalances, suggestPayments } = require("../src/lib/money");

// The page "All numbers" calculates spent, share and settled in the browser. These tests make sure
// that they always fit the balances of the server.

let web;
let money;
before(async () => {
  web = await import("../../web/lib/numbers.js"); // the web app uses import, not require
  money = await import("../../web/lib/money.js");
});

// ---------- Small helpers ----------

const taka = (amount) => amount * 100; // the code uses poisha
const random = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const pick = (list) => list[random(0, list.length - 1)];
// Some people of the list, at least one, in the same order.
function pickSome(list) {
  const some = list.filter(() => Math.random() < 0.5);
  return some.length > 0 ? some : [pick(list)];
}

// The same shape as the answer of GET /groups/:id. The balances come from the server's code.
// `active` are the people who did not leave.
function makeData({ ids, active = ids, myMemberId = ids[0], expenses, payments = [] }) {
  const balance = computeBalances(ids, expenses, payments);
  return {
    myMemberId,
    members: active.map((id) => ({ id, name: id })),
    balances: ids.map((id) => ({ memberId: id, amount: balance[id] })),
    expenses: expenses.filter((expense) => !expense.deletedAt),
    payments,
  };
}

function equalBill(amount, payer, people) {
  const splits = splitAmount(amount, people.map((memberId) => ({ memberId, weight: 1 })));
  return { payers: [{ memberId: payer, amount }], splits };
}

// The table as the user reads it: [name, spent, share, settled, now].
const write = (name, row) => [
  name,
  money.formatNumber(row.spent),
  money.formatNumber(row.share),
  money.signedNumber(row.settled),
  money.signedNumber(row.now),
];
const tableOf = (rows) => [...rows.map((row) => write(row.memberId, row)), write("Total", web.addUp(rows))];

// ---------- The worked example of section 8 in docs/PROJECT.md ----------

const friends = ["You", "Rafi", "Sadia", "Tanvir", "Nusrat"];
const tourBills = [
  equalBill(taka(6500), "You", friends), // bus tickets
  equalBill(taka(12000), "Rafi", friends), // hotel
  equalBill(taka(1600), "Tanvir", ["You", "Rafi", "Sadia", "Tanvir"]), // boat ride
  equalBill(taka(4850), "Sadia", friends), // seafood dinner
  equalBill(taka(1250), "You", friends), // breakfast
];

test("the worked example: exactly the table of the plan", () => {
  const rows = web.countNumbers(makeData({ ids: friends, expenses: tourBills }));
  assert.deepEqual(tableOf(rows), [
    ["You", "7,750", "5,320", "0", "+2,430"],
    ["Rafi", "12,000", "5,320", "0", "+6,680"],
    ["Sadia", "4,850", "5,320", "0", "−470"],
    ["Tanvir", "1,600", "5,320", "0", "−3,720"],
    ["Nusrat", "0", "4,920", "0", "−4,920"],
    ["Total", "26,200", "26,200", "0", "0"],
  ]);
});

test("the worked example after Nusrat pays Rafi", () => {
  for (const status of ["pending", "confirmed"]) {
    const payments = [{ from: "Nusrat", to: "Rafi", amount: taka(4920), status }];
    const data = makeData({ ids: friends, expenses: tourBills, payments });
    const rows = web.countNumbers(data);
    assert.deepEqual(tableOf(rows), [
      ["You", "7,750", "5,320", "0", "+2,430"],
      ["Rafi", "12,000", "5,320", "−4,920", "+1,760"],
      ["Sadia", "4,850", "5,320", "0", "−470"],
      ["Tanvir", "1,600", "5,320", "0", "−3,720"],
      ["Nusrat", "0", "4,920", "+4,920", "0"],
      ["Total", "26,200", "26,200", "0", "0"],
    ]);
    const balance = Object.fromEntries(data.balances.map((row) => [row.memberId, row.amount]));
    assert.equal(suggestPayments(balance).length, 3); // three payments are left
  }
});

test("a rejected payment changes nothing", () => {
  const payments = [{ from: "Nusrat", to: "Rafi", amount: taka(4920), status: "rejected" }];
  assert.deepEqual(
    web.countNumbers(makeData({ ids: friends, expenses: tourBills, payments })),
    web.countNumbers(makeData({ ids: friends, expenses: tourBills })),
  );
});

test("I am always the first row, and the others keep their order", () => {
  const names = (myMemberId) =>
    web.countNumbers(makeData({ ids: friends, myMemberId, expenses: tourBills })).map((row) => row.memberId);
  assert.deepEqual(names("Tanvir"), ["Tanvir", "You", "Rafi", "Sadia", "Nusrat"]);
});

test("a person who left is only in the table with a number that is not 0", () => {
  const ids = ["You", "Rafi", "Mim", "Sadia"];
  const active = ["You", "Sadia"];
  // Rafi left and is square, but he paid for a bill. Mim left and was never on a bill.
  const expenses = [equalBill(taka(100), "Rafi", ["Rafi"])];
  const rows = web.countNumbers(makeData({ ids, active, expenses }));
  assert.deepEqual(rows.map((row) => row.memberId), ["You", "Rafi", "Sadia"]);
  assert.deepEqual(write("Total", web.addUp(rows)), ["Total", "100", "100", "0", "0"]);
});

// ---------- Random groups ----------

// Bills of every kind: equal, shares, treats, and with several payers. Some are deleted.
function randomBill(ids) {
  const payers = pickSome(ids).map((memberId) => ({ memberId, amount: random(1, 1000000) }));
  const amount = payers.reduce((sum, payer) => sum + payer.amount, 0);
  const people = pickSome(ids).map((memberId) => ({ memberId, weight: random(1, 5) }));
  const isTreat = Math.random() < 0.2;
  const splits = isTreat ? payers : splitAmount(amount, people, random(0, 50));
  return { payers, splits, deletedAt: Math.random() < 0.1 ? new Date() : null };
}

function randomPayment(ids) {
  const from = pick(ids);
  const to = pick(ids.filter((id) => id !== from));
  const status = pick(["pending", "confirmed", "rejected", "cancelled"]);
  return { from, to, amount: random(1, 1000000), status };
}

test("5,000 random groups: spent minus share plus settled is the balance of the server", () => {
  for (let i = 0; i < 5000; i += 1) {
    const ids = Array.from({ length: random(1, 12) }, (_, index) => `person ${index}`);
    const myMemberId = pick(ids);
    const active = ids.filter((id) => id === myMemberId || Math.random() < 0.8);
    const expenses = Array.from({ length: random(0, 8) }, () => randomBill(ids));
    const payments =
      ids.length > 1 ? Array.from({ length: random(0, 8) }, () => randomPayment(ids)) : [];
    const rows = web.countNumbers(makeData({ ids, active, myMemberId, expenses, payments }));

    const group = JSON.stringify({ ids, active, myMemberId, expenses, payments });
    const balance = computeBalances(ids, expenses, payments);
    for (const { memberId, spent, share, settled, now } of rows) {
      assert.equal(spent - share + settled, balance[memberId], group);
      assert.equal(now, balance[memberId], group);
    }
    // Nobody with money is missing in the table.
    const missing = ids.filter((id) => !rows.some((row) => row.memberId === id));
    for (const id of missing) assert.ok(balance[id] === 0 && !active.includes(id), group);

    const total = web.addUp(rows);
    const allBills = expenses.filter((expense) => !expense.deletedAt).flatMap((expense) => expense.payers);
    assert.equal(total.spent, allBills.reduce((sum, payer) => sum + payer.amount, 0), group);
    assert.equal(total.share, total.spent, group);
    assert.equal(total.settled, 0, group);
    assert.equal(total.now, 0, group);
    assert.equal(rows[0].memberId, myMemberId, group);
  }
});

// ---------- The words and the signs ----------

test("my numbers in simple words, for every case", () => {
  const zero = { spent: 0, share: 0, paid: 0, got: 0, now: 0 };
  const say = (row, hasBills = true) => {
    const amounts = Object.fromEntries(Object.entries(row).map(([key, amount]) => [key, taka(amount)]));
    return web.rowInWords({ ...zero, ...amounts }, hasBills);
  };
  const cases = [
    [{ spent: 7750, share: 5320, now: 2430 }, "You spent ৳7,750. Your share is ৳5,320. So you get back ৳2,430."],
    [{ spent: 6750, share: 4965, got: 1270, now: 515 }, "You spent ৳6,750. Your share is ৳4,965. You already got ৳1,270 from friends. So you get back ৳515."],
    [{ share: 4920, now: -4920 }, "You spent ৳0. Your share is ৳4,920. So you owe ৳4,920."],
    [{ share: 4920, paid: 4920 }, "You spent ৳0. Your share is ৳4,920. You already paid ৳4,920 to friends. So you are square."],
    [{ spent: 100, share: 300, paid: 250, got: 80, now: -30 }, "You spent ৳100. Your share is ৳300. You already paid ৳250 to friends and got ৳80 from friends. So you owe ৳30."],
    [{}, "You spent ৳0. Your share is ৳0. So you are square."],
  ];
  for (const [row, text] of cases) assert.equal(say(row), text);
  assert.equal(say({}, false), "There are no bills. So you are square.");
  assert.equal(
    say({ paid: 100, now: 100 }, false),
    "There are no bills. You already paid ৳100 to friends. So you get back ৳100.",
  );
});

test("numbers without the taka sign, and with + or a real minus sign", () => {
  assert.equal(money.formatNumber(taka(10000000)), "1,00,00,000");
  assert.equal(money.formatNumber(1050), "10.50");
  assert.equal(money.signedNumber(127000), "+1,270");
  assert.equal(money.signedNumber(-47050), "−470.50");
  assert.equal(money.signedNumber(0), "0");
});
