// All money is stored as whole poisha (1 taka = 100 poisha). Never use decimals.

// Split `total` between people. weight 1 for everyone = equal split.
// Whole-taka bills are split in whole taka, because nobody pays poisha by hand.
function splitAmount(total, people, seed = 0) {
  const unit = total % 100 === 0 ? 100 : 1;
  const units = total / unit;
  const weightSum = people.reduce((sum, p) => sum + p.weight, 0);
  const rows = people.map((p, i) => {
    const exactTop = units * p.weight;             // numerator, stays an integer
    return {
      memberId: p.memberId,
      units: Math.floor(exactTop / weightSum),
      left: exactTop % weightSum,
      turn: (i - (seed % people.length) + people.length) % people.length,
    };
  });
  let extra = units - rows.reduce((sum, r) => sum + r.units, 0);
  // Biggest leftover first. `turn` changes who gets the extra taka each time.
  const order = [...rows].sort((a, b) => b.left - a.left || a.turn - b.turn);
  for (let i = 0; i < extra; i++) order[i].units += 1;
  return rows.map((r) => ({ memberId: r.memberId, amount: r.units * unit }));
}

// balance > 0: this person gets money back. balance < 0: this person owes.
function computeBalances(memberIds, expenses, settlements) {
  const balance = Object.fromEntries(memberIds.map((id) => [id, 0]));
  for (const e of expenses) {
    if (e.deletedAt) continue;
    for (const p of e.payers) balance[p.memberId] += p.amount;
    for (const s of e.splits) balance[s.memberId] -= s.amount;
  }
  for (const s of settlements) {
    if (s.status === 'rejected' || s.status === 'cancelled') continue;
    balance[s.from] += s.amount;   // paid money, so owes less
    balance[s.to] -= s.amount;     // got money, so is owed less
  }
  return balance;
}

// Turn balances into a short "who pays whom" list.
function suggestPayments(balance) {
  // Balances must add up to 0. If they do not, the loop below would never end.
  const total = Object.values(balance).reduce((sum, amount) => sum + amount, 0);
  if (total !== 0) throw new Error('Balances do not add up to 0');
  const getters = [], payers = [], plan = [];
  for (const [id, amount] of Object.entries(balance)) {
    if (amount > 0) getters.push({ id, amount });
    if (amount < 0) payers.push({ id, amount: -amount });
  }
  // Step 1: exact matches. One payment clears two people.
  for (const p of payers) {
    const g = getters.find((x) => x.amount === p.amount && x.amount > 0);
    if (g) { plan.push({ from: p.id, to: g.id, amount: p.amount }); g.amount = 0; p.amount = 0; }
  }
  // Step 2: the person who owes most pays the person who is owed most. Repeat.
  const big = (list) => list.reduce((a, b) => (b.amount > a.amount ? b : a));
  while (payers.some((p) => p.amount > 0)) {
    const p = big(payers), g = big(getters);
    const amount = Math.min(p.amount, g.amount);
    plan.push({ from: p.id, to: g.id, amount });
    p.amount -= amount; g.amount -= amount;
  }
  return plan;
}

module.exports = { splitAmount, computeBalances, suggestPayments };
