// The calculation for the page "All numbers". `data` is the answer of GET /groups/:id.
// server/test/numbers.test.js compares it with the balances of the server.
import { formatTaka } from "./money.js"; // not "@/lib", because the test on the server reads this file

// The server counts the same ones. A rejected or cancelled payment does not count.
export const doesCount = ({ status }) => status === "pending" || status === "confirmed";

// One row for each person, me first:
//   spent: what this person paid for bills     share: this person's part of the bills
//   paid, got: money to friends and from them  settled: paid minus got
//   now: the balance from the server
// It is always true that spent - share + settled = now.
export function countNumbers({ members, balances, expenses, payments, myMemberId }) {
  // `balances` has everybody, also people who left.
  const rows = new Map(
    balances.map(({ memberId, amount }) => [
      memberId,
      { memberId, spent: 0, share: 0, paid: 0, got: 0, now: amount },
    ]),
  );

  for (const { payers, splits } of expenses) {
    for (const { memberId, amount } of payers) rows.get(memberId).spent += amount;
    for (const { memberId, amount } of splits) rows.get(memberId).share += amount;
  }
  for (const { from, to, amount } of payments.filter(doesCount)) {
    rows.get(from).paid += amount;
    rows.get(to).got += amount;
  }

  const isMember = (row) => members.some(({ id }) => id === row.memberId);
  const hasNumbers = (row) => [row.spent, row.share, row.paid, row.got, row.now].some((n) => n !== 0);
  const isMe = (row) => row.memberId === myMemberId;

  return [...rows.values()]
    .map((row) => ({ ...row, settled: row.paid - row.got }))
    .filter((row) => isMember(row) || hasNumbers(row)) // who left and has only zeros is not shown
    .sort((a, b) => isMe(b) - isMe(a)); // all others keep their order
}

// The last row of the table. Spent and share are the same, settled and now are 0.
export function addUp(rows) {
  const sum = (field) => rows.reduce((total, row) => total + row[field], 0);
  return { spent: sum("spent"), share: sum("share"), settled: sum("settled"), now: sum("now") };
}

// My row in simple words: "You spent ৳7,750. Your share is ৳5,320. So you get back ৳2,430."
export function rowInWords({ spent, share, paid, got, now }, hasBills) {
  const words = hasBills
    ? [`You spent ${formatTaka(spent)}. Your share is ${formatTaka(share)}.`]
    : ["There are no bills."];

  if (paid > 0 && got > 0) {
    words.push(`You already paid ${formatTaka(paid)} to friends and got ${formatTaka(got)} from friends.`);
  } else if (paid > 0) {
    words.push(`You already paid ${formatTaka(paid)} to friends.`);
  } else if (got > 0) {
    words.push(`You already got ${formatTaka(got)} from friends.`);
  }

  if (now > 0) words.push(`So you get back ${formatTaka(now)}.`);
  else if (now < 0) words.push(`So you owe ${formatTaka(-now)}.`);
  else words.push("So you are square.");
  return words.join(" ");
}
