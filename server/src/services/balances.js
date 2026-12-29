const { computeBalances } = require("../lib/money");

// The balance of every person in one group: { memberId: amount }.
// Above 0: this person gets money back. Below 0: this person owes.
//
// We calculate it every time and never save it, so it always fits the bills.
// `members` must be all people of the group, also those who left: their bills still count.
function getBalances(members, expenses) {
  const memberIds = members.map((member) => member.id);
  const balances = computeBalances(memberIds, expenses, []); // [] = no payments yet

  // All balances together are always 0: what one person gets, others owe. If not, something
  // is wrong, and an error is better than wrong numbers.
  const total = Object.values(balances).reduce((sum, amount) => sum + amount, 0);
  if (total !== 0) throw new Error("Balances do not add up to 0");
  return balances;
}

module.exports = { getBalances };
