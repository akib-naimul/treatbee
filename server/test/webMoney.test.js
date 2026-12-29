const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const serverMoney = require("../src/lib/money");
const serverFormatTaka = require("../src/lib/formatTaka");

// The web app and the server each have a copy of some money code. These tests make sure
// that both copies always give the same result.

let web;
before(async () => {
  web = await import("../../web/lib/money.js"); // the web app uses import, not require
});

const random = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

// Half of the amounts are in whole taka. Some are as big as a bill can be.
function randomAmount() {
  const biggest = [100, 100000, 1000000000][random(0, 2)];
  const amount = random(1, biggest);
  return Math.random() < 0.5 && amount >= 100 ? amount - (amount % 100) : amount;
}

test("10,000 random bills: the phone and the server calculate the same shares", () => {
  for (let i = 0; i < 10000; i += 1) {
    const total = randomAmount();
    const seed = random(0, 200);
    const isEqual = Math.random() < 0.5;
    const people = Array.from({ length: random(1, 50) }, (_, index) => ({
      memberId: `person ${index}`,
      weight: isEqual ? 1 : random(1, 100),
    }));
    const shares = web.splitAmount(total, people, seed);
    assert.deepEqual(
      shares,
      serverMoney.splitAmount(total, people, seed),
      JSON.stringify({ total, seed, people }),
    );
    assert.equal(shares.reduce((sum, share) => sum + share.amount, 0), total);
  }
});

test("both formatTaka functions write the same text", () => {
  const known = [
    [0, "৳0"],
    [1, "৳0.01"],
    [50, "৳0.50"],
    [1050, "৳10.50"],
    [125000, "৳1,250"],
    [10000000, "৳1,00,000"],
    [1000000000, "৳1,00,00,000"],
  ];
  for (const [amount, text] of known) assert.equal(web.formatTaka(amount), text);
  const amounts = [...known.map(([amount]) => amount), ...Array.from({ length: 1000 }, randomAmount)];
  for (const amount of amounts) assert.equal(web.formatTaka(amount), serverFormatTaka(amount));
});

test("parseTaka reads amounts", () => {
  const good = [
    ["1250", 125000],
    ["1,250", 125000],
    ["1250.5", 125050],
    ["১২৫০", 125000],
    ["১,২৫০.৭৫", 125075],
    ["10.50", 1050],
    ["10.05", 1005],
    ["0.29", 29], // 0.29 * 100 is 28.999... with decimal math
    ["1.15", 115],
    [" 300 ", 30000],
    ["007", 700],
    ["0", 0],
    [".5", 50],
    ["1250.", 125000], // the user is still typing
    ["1,00,000", 10000000],
    ["100,000", 10000000],
    ["1,00,00,000", 1000000000],
  ];
  for (const [text, amount] of good) assert.equal(web.parseTaka(text), amount, text);
});

test("parseTaka gives null for everything else", () => {
  const bad = ["", "   ", ".", ",", "abc", "12a", "1.234", "১.২৩৪", "10,50", "1,2,3", ",250", "1250,"];
  bad.push("1.2.3", "-5", "+5", "1e5", "৳5", "1 250", "Infinity", "9".repeat(30));
  for (const text of bad) assert.equal(web.parseTaka(text), null, text);
});

test("parseTaka reads back what formatTaka and amountText write", () => {
  for (let i = 0; i < 1000; i += 1) {
    const amount = randomAmount();
    assert.equal(web.parseTaka(web.formatTaka(amount).slice(1)), amount);
    assert.equal(web.parseTaka(web.amountText(amount)), amount);
  }
});

test("amountText: the text for an amount input", () => {
  for (const [amount, text] of [[125000, "1250"], [1050, "10.50"], [1005, "10.05"], [1, "0.01"], [1000000000, "10000000"]]) {
    assert.equal(web.amountText(amount), text);
  }
});
