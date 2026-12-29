// The history of one bill as sentences, like "Sadia changed the amount from ৳4,580 to ৳4,850".
import { shortDate } from "@/lib/dates";
import { nameOf } from "@/lib/expenses";
import { formatTaka } from "@/lib/money";

const SIMPLE = {
  expense_added: "added this",
  expense_deleted: "deleted this",
  expense_restored: "restored this",
};

// Inside a sentence we write "you", not "You".
function smallName(memberId, data) {
  const name = nameOf(memberId, data);
  return name === "You" ? "you" : name;
}

// ["you", "Rafi", "Sadia"] -> "you, Rafi and Sadia"
const joinWords = (words) =>
  words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;

// "Rafi ৳600 and Sadia ৳400"
const namesWithAmounts = (rows, data) =>
  joinWords(rows.map((row) => `${smallName(row.memberId, data)} ${formatTaka(row.amount)}`));

// "Rafi", or with the amounts when more than one person paid. With one person the amount is
// the amount of the bill, and that has its own line.
function payersText({ payers }, data) {
  if (payers.length === 1) return smallName(payers[0].memberId, data);
  return namesWithAmounts(payers, data);
}

// How the bill was split: what the user chose, not the calculated shares.
// "equal (you and Rafi)", "shares (you 2 and Rafi 1)", "exact (you ৳600 and Rafi ৳400)"
function splitText({ splitType, splits }, data) {
  if (splitType === "treat") return "a treat";
  if (splitType === "exact") return `exact (${namesWithAmounts(splits, data)})`;
  if (splitType === "shares") {
    const people = splits.map((row) => `${smallName(row.memberId, data)} ${row.weight}`);
    return `shares (${joinWords(people)})`;
  }
  return `equal (${joinWords(splits.map((row) => smallName(row.memberId, data)))})`;
}

// The sentences of one line in the history: one for each thing that changed.
// `data` has the names of the members.
export function historyTexts({ type, actorMemberId, before, after }, data) {
  const who = nameOf(actorMemberId, data);
  if (type !== "expense_changed") return [`${who} ${SIMPLE[type]}`];

  const texts = [];
  function compare(what, oldText, newText) {
    if (oldText !== newText) texts.push(`${who} changed ${what} from ${oldText} to ${newText}`);
  }

  compare("the amount", formatTaka(before.amount), formatTaka(after.amount));
  compare("the title", `"${before.title}"`, `"${after.title}"`);
  compare("the date", shortDate(before.date), shortDate(after.date));
  if (!before.note && after.note) texts.push(`${who} added the note "${after.note}"`);
  else if (before.note && !after.note) texts.push(`${who} removed the note "${before.note}"`);
  else compare("the note", `"${before.note}"`, `"${after.note}"`);
  compare("who paid", payersText(before, data), payersText(after, data));
  compare("the split", splitText(before, data), splitText(after, data));
  return texts;
}
