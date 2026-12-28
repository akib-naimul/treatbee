const test = require('node:test');
const assert = require('node:assert/strict');
const { splitAmount, computeBalances, suggestPayments } = require('../src/lib/money');

// ---------- Small helpers ----------

// The plan writes taka. The code uses poisha. 1 taka = 100 poisha.
const taka = (amount) => amount * 100;

// Everyone has weight 1, so everyone pays the same.
const equal = (...ids) => ids.map((memberId) => ({ memberId, weight: 1 }));

// Only the amounts, in the same order as the people.
const amounts = (rows) => rows.map((row) => row.amount);

const sum = (numbers) => numbers.reduce((total, n) => total + n, 0);

// One bill with one payer, split equally.
const bill = (total, paidBy, people) => ({
  payers: [{ memberId: paidBy, amount: total }],
  splits: splitAmount(total, equal(...people)),
});

// ---------- The worked example from the plan ----------

const friends = ['You', 'Rafi', 'Sadia', 'Tanvir', 'Nusrat'];
const trip = [
  bill(taka(6500), 'You', friends), // bus tickets
  bill(taka(12000), 'Rafi', friends), // hotel
  bill(taka(1600), 'Tanvir', ['You', 'Rafi', 'Sadia', 'Tanvir']), // boat, not Nusrat
  bill(taka(4850), 'Sadia', friends), // seafood dinner
  bill(taka(1250), 'You', friends), // breakfast
];

test('worked example: every balance is correct', () => {
  assert.deepEqual(computeBalances(friends, trip, []), {
    You: taka(2430),
    Rafi: taka(6680),
    Sadia: taka(-470),
    Tanvir: taka(-3720),
    Nusrat: taka(-4920),
  });
});

test('worked example: all four payments are correct', () => {
  const payments = suggestPayments(computeBalances(friends, trip, []));
  assert.deepEqual(payments, [
    { from: 'Nusrat', to: 'Rafi', amount: taka(4920) },
    { from: 'Tanvir', to: 'You', amount: taka(2430) },
    { from: 'Tanvir', to: 'Rafi', amount: taka(1290) },
    { from: 'Sadia', to: 'Rafi', amount: taka(470) },
  ]);
});

test('after Nusrat pays Rafi, Rafi gets 1,760 and three payments are left', () => {
  const paid = [{ from: 'Nusrat', to: 'Rafi', amount: taka(4920), status: 'confirmed' }];
  const balance = computeBalances(friends, trip, paid);
  assert.equal(balance.Rafi, taka(1760));
  assert.equal(balance.Nusrat, 0);
  assert.equal(suggestPayments(balance).length, 3);
});

// ---------- What counts in a balance ----------

// Rafi paid 100 for himself and Sadia, so Sadia owes him 50. Then Sadia pays 50.
const balanceWithStatus = (status) =>
  computeBalances(
    ['Rafi', 'Sadia'],
    [bill(taka(100), 'Rafi', ['Rafi', 'Sadia'])],
    [{ from: 'Sadia', to: 'Rafi', amount: taka(50), status }],
  );

for (const status of ['pending', 'confirmed']) {
  test(`a ${status} payment counts`, () => {
    assert.deepEqual(balanceWithStatus(status), { Rafi: 0, Sadia: 0 });
  });
}

for (const status of ['rejected', 'cancelled']) {
  test(`a ${status} payment does not count`, () => {
    assert.deepEqual(balanceWithStatus(status), { Rafi: taka(50), Sadia: taka(-50) });
  });
}

test('a deleted bill does not count', () => {
  const people = ['Rafi', 'Sadia'];
  const kept = bill(taka(100), 'Rafi', people);
  const deleted = { ...bill(taka(900), 'Sadia', people), deletedAt: new Date() };
  assert.deepEqual(computeBalances(people, [kept, deleted], []), {
    Rafi: taka(50),
    Sadia: taka(-50),
  });
});

// ---------- Splitting one bill ----------

test('100 taka between 3 people is 34, 33, 33', () => {
  const rows = splitAmount(taka(100), equal('a', 'b', 'c'));
  assert.deepEqual(amounts(rows), [taka(34), taka(33), taka(33)]);
});

test('a different seed gives the extra taka to a different person', () => {
  const people = equal('a', 'b', 'c');
  assert.deepEqual(amounts(splitAmount(taka(100), people, 1)), [taka(33), taka(34), taka(33)]);
  assert.deepEqual(amounts(splitAmount(taka(100), people, 2)), [taka(33), taka(33), taka(34)]);
});

test('1 taka between 3 people: one person pays it all', () => {
  const rows = splitAmount(taka(1), equal('a', 'b', 'c'));
  assert.deepEqual(amounts(rows), [taka(1), 0, 0]);
});

test('a bill with only 1 person: that person has the full share', () => {
  const rows = splitAmount(taka(250), equal('a'));
  assert.deepEqual(rows, [{ memberId: 'a', amount: taka(250) }]);
});

test('10.50 taka between 4 people is split in poisha', () => {
  const rows = splitAmount(1050, equal('a', 'b', 'c', 'd')); // 1050 poisha = 10.50 taka
  assert.deepEqual(amounts(rows), [263, 263, 262, 262]);
});

test('shares: 900 taka with weights 2 and 1 is 600 and 300', () => {
  const rows = splitAmount(taka(900), [
    { memberId: 'couple', weight: 2 },
    { memberId: 'single', weight: 1 },
  ]);
  assert.deepEqual(amounts(rows), [taka(600), taka(300)]);
});

test('a very big bill still adds up exactly', () => {
  const people = equal('a', 'b', 'c', 'd', 'e', 'f', 'g');
  const wholeTaka = taka(1000000000); // 100 crore taka
  const notWholeTaka = wholeTaka + 1; // the same bill plus 1 poisha
  assert.equal(sum(amounts(splitAmount(wholeTaka, people))), wholeTaka);
  assert.equal(sum(amounts(splitAmount(notWholeTaka, people))), notWholeTaka);
});

// ---------- Special bills ----------

test('two payers on one bill', () => {
  const people = ['Rafi', 'Sadia', 'Tanvir'];
  const dinner = {
    payers: [
      { memberId: 'Rafi', amount: taka(600) },
      { memberId: 'Sadia', amount: taka(300) },
    ],
    splits: splitAmount(taka(900), equal(...people)), // 300 each
  };
  const balance = computeBalances(people, [dinner], []);
  assert.deepEqual(balance, { Rafi: taka(300), Sadia: 0, Tanvir: taka(-300) });
  assert.deepEqual(suggestPayments(balance), [{ from: 'Tanvir', to: 'Rafi', amount: taka(300) }]);
});

test('my treat: nobody owes anything', () => {
  const treat = {
    payers: [{ memberId: 'Rafi', amount: taka(800) }],
    splits: [{ memberId: 'Rafi', amount: taka(800) }],
  };
  const balance = computeBalances(['Rafi', 'Sadia'], [treat], []);
  assert.deepEqual(balance, { Rafi: 0, Sadia: 0 });
  assert.deepEqual(suggestPayments(balance), []);
});

test('suggestPayments throws an error if the balances do not add up to 0', () => {
  const error = { message: 'Balances do not add up to 0' };
  assert.throws(() => suggestPayments({ Rafi: taka(-100), Sadia: taka(50) }), error);
  assert.throws(() => suggestPayments({ Rafi: taka(100) }), error);
});

test('shares: the person with the biggest leftover gets the extra taka', () => {
  // Exact shares are 33.33 and 66.67, so the extra taka goes to the couple.
  const rows = splitAmount(taka(100), [
    { memberId: 'single', weight: 1 },
    { memberId: 'couple', weight: 2 },
  ]);
  assert.deepEqual(amounts(rows), [taka(33), taka(67)]);
});

test('equal amounts are matched first, so there are fewer payments', () => {
  const payments = suggestPayments({ a: taka(-60), b: taka(-40), c: taka(40), d: taka(35), e: taka(25) });
  assert.deepEqual(payments, [
    { from: 'b', to: 'c', amount: taka(40) },
    { from: 'a', to: 'd', amount: taka(35) },
    { from: 'a', to: 'e', amount: taka(25) },
  ]);
});

// ---------- 10,000 random groups ----------

// Random numbers from a fixed start, so every run makes the same groups.
// If a group fails, it fails again next time and we can find the problem.
let state = 2027;
function randomInt(min, max) {
  state = (state * 48271) % 2147483647;
  return min + (state % (max - min + 1));
}

// Pick `count` different people from the list.
function pickPeople(ids, count) {
  const left = [...ids];
  const picked = [];
  while (picked.length < count) {
    picked.push(left.splice(randomInt(0, left.length - 1), 1)[0]);
  }
  return picked;
}

function randomBill(ids) {
  // Half of the bills are whole taka. The other half can have poisha.
  const total = randomInt(0, 1) ? taka(randomInt(1, 20000)) : randomInt(2, 2000000);

  // Half of the bills are equal. The other half use shares from 1 to 4.
  const isEqual = randomInt(0, 1) === 1;
  const people = pickPeople(ids, randomInt(1, ids.length)).map((memberId) => ({
    memberId,
    weight: isEqual ? 1 : randomInt(1, 4),
  }));

  // One or two payers. They do not have to be in the split.
  const payerIds = pickPeople(ids, randomInt(1, 2));
  const first = payerIds.length === 2 ? randomInt(1, total - 1) : total;
  const payers = [{ memberId: payerIds[0], amount: first }];
  if (payerIds.length === 2) payers.push({ memberId: payerIds[1], amount: total - first });

  return { total, payers, splits: splitAmount(total, people, randomInt(0, 1000)) };
}

test('10,000 random groups of 2 to 12 people always work out', () => {
  for (let group = 1; group <= 10000; group++) {
    const ids = Array.from({ length: randomInt(2, 12) }, (_, i) => `m${i}`);
    const bills = Array.from({ length: randomInt(1, 8) }, () => randomBill(ids));

    for (const b of bills) {
      const shares = amounts(b.splits);
      assert.equal(sum(shares), b.total, `group ${group}: shares must add up to the bill`);
      assert.ok(
        shares.every((s) => Number.isInteger(s) && s >= 0),
        `group ${group}: every share must be whole poisha and not below 0`,
      );
    }

    const balance = computeBalances(ids, bills, []);
    assert.equal(sum(Object.values(balance)), 0, `group ${group}: balances must add up to 0`);

    const payments = suggestPayments(balance);
    assert.ok(payments.length <= ids.length - 1, `group ${group}: too many payments`);

    // Make all the payments. Now everyone must be at 0.
    const paid = payments.map((p) => ({ ...p, status: 'confirmed' }));
    const after = computeBalances(ids, bills, paid);
    assert.ok(
      Object.values(after).every((amount) => amount === 0),
      `group ${group}: everyone must be at 0 after the payments`,
    );
  }
});
