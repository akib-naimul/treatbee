// What is not finished in a group, for the question before the owner closes it.
import { findLeft, nameOf } from "@/lib/expenses";
import { formatTaka } from "@/lib/money";

// "Rafi still owes ৳470. 2 payments wait for an answer." or "" if everything is done.
// `data` is the answer of GET /groups/:id.
export function openMoneyText(data) {
  const texts = [];

  const owing = data.balances.filter((row) => row.amount < 0);
  if (owing.length === 1) {
    const name = nameOf(owing[0].memberId, data);
    const owes = name === "You" ? "owe" : "owes";
    texts.push(`${name} still ${owes} ${formatTaka(-owing[0].amount)}.`);
  }
  if (owing.length > 1) texts.push(`${owing.length} people still owe money.`);

  // If one of the two left, nobody can answer any more.
  const waiting = data.payments.filter(
    ({ status, from, to }) => status === "pending" && !findLeft([from, to], data),
  ).length;
  if (waiting === 1) texts.push("1 payment waits for an answer.");
  if (waiting > 1) texts.push(`${waiting} payments wait for an answer.`);

  return texts.join(" ");
}
