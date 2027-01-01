// The form of a payment without the screen: what is filled in, and what is wrong.
import { dayText } from "@/lib/dates";
import { nameOf } from "@/lib/expenses";
import { amountProblem, dateProblem } from "@/lib/formProblems";
import { amountText, formatTaka, parseTaka } from "@/lib/money";

const iAmOwner = ({ group, myMemberId }) => group.ownerMemberId === myMemberId;

// May I record this payment? The server has the same rule: the payer, the receiver or the owner.
// Both people must be active members, because `members` has only them.
export function mayRecord({ from, to }, data) {
  const isMember = (memberId) => data.members.some(({ id }) => id === memberId);
  const isMine = from === data.myMemberId || to === data.myMemberId;
  return isMember(from) && isMember(to) && from !== to && (isMine || iAmOwner(data));
}

// The suggested amount for these two people as text, or "" if there is none.
function suggestedText(from, to, { suggestedPayments }) {
  const one = suggestedPayments.find((payment) => payment.from === from && payment.to === to);
  return one ? amountText(one.amount) : "";
}

// `from` and `to` are "" if the page has to ask who paid whom. Then I start as the payer.
export function startForm(from, to, data) {
  const suggested = suggestedText(from, to, data);
  return {
    from: from || data.myMemberId,
    to,
    amount: suggested,
    suggested, // what we filled in, so we know if the user changed it
    method: "bkash",
    paidOn: dayText(),
    note: "",
  };
}

// Somebody who left or was merged cannot be in a new payment, so then nobody is picked.
export function withoutLeft(form, { members }) {
  const pickedId = (memberId) => (members.some(({ id }) => id === memberId) ? memberId : "");
  return { ...form, from: pickedId(form.from), to: pickedId(form.to) };
}

// The user picks a person for `field`, which is "from" or "to". Gives back the new form.
export function pickPerson(form, field, id, data) {
  const other = field === "from" ? "to" : "from";
  const people = { from: form.from, to: form.to, [field]: id };
  // The same person cannot be both, so the two change places.
  if (form[other] === id) people[other] = form[field];
  // Only the owner can record a payment between two other people.
  else if (id !== data.myMemberId && !iAmOwner(data)) people[other] = data.myMemberId;

  // New people have another suggested amount. An amount that the user typed stays.
  const suggested = suggestedText(people.from, people.to, data);
  const amount = form.amount === form.suggested ? suggested : form.amount;
  return { ...form, ...people, amount, suggested };
}

// Everything that must be fixed before saving, from top to bottom.
// `focusId` is the id of the input to go to. `firstId` is the first person in the lists.
export function findPaymentProblems(form, firstId) {
  const problems = [
    { field: "from", text: form.from ? "" : "Please choose who paid.", focusId: `from-${firstId}` },
    {
      field: "to",
      text: form.to ? "" : "Please choose who got the money.",
      focusId: `to-${firstId}`,
    },
    { field: "amount", text: amountProblem(form.amount), focusId: "amount" },
    { field: "date", text: dateProblem(form.paidOn), focusId: "date" },
  ];
  return problems.filter((problem) => problem.text !== "");
}

// A friendly warning if this is too much money, or "". Saving is still possible.
export function tooMuchText({ from, to, amount }, data) {
  if (!from || !to || amountProblem(amount) !== "") return "";
  const paid = parseTaka(amount);
  const balanceOf = (memberId) => data.balances.find((row) => row.memberId === memberId).amount;
  const owes = Math.max(-balanceOf(from), 0);
  const getsBack = Math.max(balanceOf(to), 0);

  // "You owe" but "Rafi owes"
  const who = (memberId, me, other) => {
    const name = nameOf(memberId, data);
    return name === "You" ? `You ${me}` : `${name} ${other}`;
  };
  const texts = [];
  if (paid > owes) {
    texts.push(
      owes === 0
        ? `${who(from, "don't", "doesn't")} owe anything now.`
        : `${who(from, "owe", "owes")} only ${formatTaka(owes)}.`,
    );
  }
  if (paid > getsBack) {
    texts.push(
      getsBack === 0
        ? `${who(to, "don't", "doesn't")} get anything back now.`
        : `${who(to, "get", "gets")} back only ${formatTaka(getsBack)}.`,
    );
  }
  return texts.length > 0 ? `${texts.join(" ")} You can still save this.` : "";
}
