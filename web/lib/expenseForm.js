// The form of a bill without the screen: what is typed, what it means, and what is wrong.
import { dayText } from "@/lib/dates";
import { WRONG_NUMBER, amountProblem, dateProblem } from "@/lib/formProblems";
import { findMerged } from "@/lib/expenses";
import { MAX_AMOUNT, amountText, formatTaka, parseTaka, splitAmount } from "@/lib/money";

export const MANY = "many"; // the payer when "More than one" is picked
export const MAX_WEIGHT = 100;

// Amounts stay as the user typed them. Each part of the form has its own place, so changing
// the payer or the split type never loses what is typed in another part.
export function emptyForm() {
  return {
    amount: "",
    title: "",
    memberIds: [], // the people of the group at my last change. See withoutMerged.
    payer: "", // a member id or MANY. "" means me.
    paid: {}, // for "More than one": member id -> typed amount
    splitType: "equal",
    leftOut: [], // for "equal": the ids of the people who are not ticked
    weights: {}, // for "shares": member id -> number of shares. No number means 1.
    exact: {}, // for "exact": member id -> typed amount
    isTreat: false,
    date: dayText(),
    note: "",
  };
}

// The same form, filled in from a saved bill. People who are not in the bill stay out of it
// in every split type, also people who joined the group later.
export function formOf(expense, members) {
  const { amount, title, payers, splitType, splits, date, note } = expense;
  const splitOf = (id) => splits.find((row) => row.memberId === id);
  // [{ memberId, amount }] -> { member id: "1250" }
  const typedAmounts = (rows) =>
    Object.fromEntries(rows.map((row) => [row.memberId, amountText(row.amount)]));

  return {
    amount: amountText(amount),
    title,
    memberIds: [], // after a merge the server says that this form is too old
    payer: payers.length === 1 ? payers[0].memberId : MANY,
    paid: typedAmounts(payers),
    splitType: splitType === "treat" ? "equal" : splitType,
    leftOut: members.map(({ id }) => id).filter((id) => !splitOf(id)),
    // A person who is in the bill without a number (exact, treat) gets 1.
    weights: Object.fromEntries(
      members.map(({ id }) => [id, splitOf(id) ? (splitOf(id).weight ?? 1) : 0]),
    ),
    exact: typedAmounts(splits),
    isTreat: splitType === "treat",
    date,
    note,
  };
}

// Two people can be merged into one while I type, or while the draft waits on this phone. These are
// the ones from the form who are somebody else now.
export const findMergedSince = (form, data) =>
  form.memberIds.map((id) => findMerged(id, data)).filter(Boolean);

// The same form with the person who stayed. The page also says that somebody must check it.
export function withoutMerged(form, data) {
  return findMergedSince(form, data).reduce(moveToMerged, form);
}

function moveToMerged(form, { id: oldId, mergedInto: newId }) {
  const weightOf = (id) => form.weights[id] ?? 1;
  return {
    ...form,
    memberIds: form.memberIds.filter((id) => id !== oldId),
    payer: form.payer === oldId ? newId : form.payer,
    paid: moveAmount(form.paid, oldId, newId),
    exact: moveAmount(form.exact, oldId, newId),
    // In the bill if one of the two was in it.
    leftOut: form.leftOut.filter(
      (id) => id !== oldId && (id !== newId || form.leftOut.includes(oldId)),
    ),
    weights: { ...form.weights, [newId]: Math.max(weightOf(oldId), weightOf(newId)) },
  };
}

// Both amounts together. If one of them is not an amount, we keep it: then the form says what is
// wrong, because the amounts do not add up.
function moveAmount(texts, oldId, newId) {
  const { [oldId]: oldText = "", [newId]: newText = "", ...others } = texts;
  if (oldText.trim() === "") return { ...others, [newId]: newText };
  if (newText.trim() === "") return { ...others, [newId]: oldText };
  const [a, b] = [parseTaka(oldText), parseTaka(newText)];
  if (a === null) return { ...others, [newId]: oldText };
  return { ...others, [newId]: b === null ? newText : amountText(a + b) };
}

// Did the user type something? If not, there is nothing to keep.
export function hasTypedText(form) {
  const texts = [form.amount, form.title, form.note];
  texts.push(...Object.values(form.paid), ...Object.values(form.exact));
  return texts.some((text) => text.trim() !== "");
}

export const sumOf = (rows) => rows.reduce((sum, row) => sum + row.amount, 0);

// "Adds up", "৳50 still to add" or "৳50 too much"
export function totalText(rows, total) {
  const difference = total - sumOf(rows);
  if (difference === 0) return "Adds up";
  if (difference > 0) return `${formatTaka(difference)} still to add`;
  return `${formatTaka(-difference)} too much`;
}

// Read one typed amount for each person. Empty or 0 means: this person is not in the list.
// `wrongId` is the first person whose text is not an amount.
function readAmounts(members, texts) {
  const rows = [];
  let wrongId = "";
  for (const { id } of members) {
    const text = (texts[id] || "").trim();
    const amount = text === "" ? 0 : parseTaka(text);
    if (amount === null) wrongId ||= id;
    else if (amount > 0) rows.push({ memberId: id, amount });
  }
  return { rows, wrongId };
}

// Turn the typed form into a bill. `splitSeed` decides who gets the extra taka.
// People in the form who are not in the group any more are never read.
export function readForm(form, { members, myMemberId }, splitSeed) {
  const total = parseTaka(form.amount); // null if it is not an amount
  const hasTotal = total > 0 && total <= MAX_AMOUNT;

  const paid = readAmounts(members, form.paid);
  const hasManyPayers = form.payer === MANY;
  const isInGroup = members.some((member) => member.id === form.payer);
  // Somebody who is not in the group any more: nobody is picked. Never put in another person.
  let payer = hasManyPayers || isInGroup ? form.payer : "";
  if (form.payer === "") payer = myMemberId;
  const onePayer = payer === "" ? [] : [{ memberId: payer, amount: total }];
  const payers = hasManyPayers ? paid.rows : onePayer;

  // The people in this bill, always in the order of the members, like on the server.
  const exact = readAmounts(members, form.exact);
  let people;
  if (form.splitType === "exact") {
    people = exact.rows;
  } else {
    const weightOf = ({ id }) =>
      form.splitType === "equal" ? Number(!form.leftOut.includes(id)) : (form.weights[id] ?? 1);
    people = members
      .map((member) => ({ memberId: member.id, weight: weightOf(member) }))
      .filter((person) => person.weight > 0);
  }

  // The shares to show. The server calculates them again with the same code.
  const canSplit = hasTotal && form.splitType !== "exact" && people.length > 0;
  const shares = canSplit ? splitAmount(total, people, splitSeed) : [];

  return { total, hasTotal, payer, payers, people, shares, paid, exact };
}

// Everything that must be fixed before saving, from top to bottom.
// `focusId` is the id of the input to go to.
export function findProblems(form, bill, { members, myMemberId }) {
  const problems = [];
  // Without a text there is no problem.
  function add(field, text, focusId = field) {
    if (text) problems.push({ field, text, focusId });
  }

  add("amount", amountProblem(form.amount));
  if (form.title.trim() === "") add("title", "Please enter what it was for.");

  // The same checks for the amounts of the payers and of an exact split.
  function checkAmounts(field, { rows, wrongId }, firstId, emptyText) {
    const firstInput = `${field}-${firstId}`;
    if (wrongId) add(field, WRONG_NUMBER, `${field}-${wrongId}`);
    else if (rows.length === 0) add(field, emptyText, firstInput);
    else if (bill.hasTotal && sumOf(rows) !== bill.total) {
      const text = `This must add up to ${formatTaka(bill.total)}. ${totalText(rows, bill.total)}.`;
      add(field, text, firstInput);
    }
  }

  if (bill.payer === "") add("payer", "Please choose who paid.", `payer-${myMemberId}`);
  if (form.payer === MANY) {
    // I am the first one in this list.
    checkAmounts("paid", bill.paid, myMemberId, "Please enter how much each person paid.");
  }

  if (!form.isTreat && form.splitType === "exact") {
    checkAmounts("exact", bill.exact, members[0].id, "Please enter the amount for each person.");
  } else if (!form.isTreat && bill.people.length === 0) {
    add("split", "Please choose who shares this bill.", `split-${members[0].id}`);
  }

  add("date", dateProblem(form.date));
  return problems;
}
