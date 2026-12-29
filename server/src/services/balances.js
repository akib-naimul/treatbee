const { computeBalances } = require("../lib/money");

// The balance of every person in one group: { memberId: amount }.
// Above 0: this person gets money back. Below 0: this person owes.
//
// We calculate it every time and never save it, so it always fits the bills and payments.
// `members` must be all people of the group, also those who left: their bills still count.
// `payments` can have every status. computeBalances leaves out the rejected and cancelled ones.
function getBalances(members, expenses, payments) {
  const memberIds = members.map((member) => member.id);
  const balances = computeBalances(memberIds, expenses, payments);

  // All balances together are always 0: what one person gets, others owe. If not, something
  // is wrong, and an error is better than wrong numbers.
  const total = Object.values(balances).reduce((sum, amount) => sum + amount, 0);
  if (total !== 0) throw new Error("Balances do not add up to 0");
  return balances;
}

// "All square": there was something to share, nobody owes anything, and nobody still has to
// answer. A person who has not joined cannot answer, so we do not wait for them.
function getIsAllSquare(members, expenses, payments, balances) {
  const canAnswer = members
    .filter((member) => member.status === "active" && member.userId !== null)
    .map((member) => member.id);
  const isWaiting = payments.some(
    (payment) => payment.status === "pending" && canAnswer.includes(String(payment.to)),
  );
  return (
    expenses.length > 0 && Object.values(balances).every((amount) => amount === 0) && !isWaiting
  );
}

module.exports = { getBalances, getIsAllSquare };
