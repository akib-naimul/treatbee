// Small texts about payments, used on every page that shows a payment.
import { dayName, momentDay, shortDate } from "@/lib/dates";
import { findLeft, nameOf, smallName } from "@/lib/expenses";
import { formatTaka } from "@/lib/money";

// The ways to pay, in the order of the buttons. The ids are the same as on the server.
// `word` is the name inside a sentence, like "by cash".
export const METHODS = [
  { id: "bkash", label: "bKash", word: "bKash" },
  { id: "nagad", label: "Nagad", word: "Nagad" },
  { id: "cash", label: "Cash", word: "cash" },
  { id: "card", label: "Card", word: "card" },
  { id: "bank", label: "Bank", word: "bank" },
];

const findMethod = (payment) => METHODS.find(({ id }) => id === payment.method);

// "You pay Rafi", "Tanvir pays you" or "Nusrat pays Rafi"
export function payText({ from, to }, data) {
  const verb = from === data.myMemberId ? "pay" : "pays";
  return `${nameOf(from, data)} ${verb} ${smallName(to, data)}`;
}

// "You paid Rafi", "Tanvir paid you" or "Nusrat paid Rafi"
export const paidWhomText = ({ from, to }, data) =>
  `${nameOf(from, data)} paid ${smallName(to, data)}`;

// "bKash, today" or "Cash, 25 Dec"
export const howAndWhenText = (payment) =>
  `${findMethod(payment).label}, ${dayName(payment.paidOn)}`;

// "By bKash, 26 Dec"
export const byText = (payment) => `By ${findMethod(payment).word}, ${dayName(payment.paidOn)}`;

export const hasJoined = (memberId, { members }) =>
  members.find((member) => member.id === memberId)?.joined;

// Does this payment still wait for an answer that can come? Not if the receiver has not joined,
// and not if one of the two left.
export const isWaiting = ({ status, from, to }, data) =>
  status === "pending" && hasJoined(to, data) && !findLeft([from, to], data);

// Why a payment is still pending.
export function waitingText({ from, to }, data) {
  if (findLeft([from, to], data)) return "Nobody confirmed this";
  if (!hasJoined(to, data)) return `${nameOf(to, data)} isn't on Treatbee yet`;
  return `Waiting for ${smallName(to, data)} to confirm`;
}

// "Did Nusrat pay you?" With the amount: "Did Nusrat pay you ৳4,920?"
export const questionText = ({ from }, data) => `Did ${nameOf(from, data)} pay you?`;
export const questionWithAmount = ({ from, amount }, data) =>
  `Did ${nameOf(from, data)} pay you ${formatTaka(amount)}?`;

// Where a payment is now: waiting, "Rafi got it, 26 Dec" or "Rafi said no".
export function statusText(payment, data) {
  const receiver = nameOf(payment.to, data);
  if (payment.status === "pending") return waitingText(payment, data);
  if (payment.status === "rejected") return `${receiver} said no`;
  return `${receiver} got it, ${momentDay(payment.confirmedAt)}`;
}

// The payments I sent that did not arrive. Only if I should still pay this person, and only my
// last payment to this person: after I record it again, the old "no" is not important.
export function findNotArrived({ payments, suggestedPayments, myMemberId }) {
  const mine = suggestedPayments.filter(({ from }) => from === myMemberId);
  const lastPayments = mine.map(({ to }) =>
    payments
      .filter((payment) => payment.from === myMemberId && payment.to === to)
      .reduce((a, b) => (a && a.createdAt > b.createdAt ? a : b), null),
  );
  return lastPayments.filter((payment) => payment?.status === "rejected");
}

// What happened after I saved a payment. `payment` is the answer of the server.
export function savedText({ from, to, status }, data) {
  const payer = nameOf(from, data);
  if (status === "pending") {
    const name = nameOf(to, data);
    return hasJoined(to, data)
      ? `Saved. ${name} will be asked to confirm.`
      : `Saved. ${name} can confirm after joining.`;
  }
  // Mostly "confirmed". After a lost connection, somebody can also have rejected it already.
  return `Saved. ${payer === "You" ? "Your" : `${payer}'s`} payment is ${status}.`;
}

// The WhatsApp message to a person who said that my payment did not arrive.
export function askAgainText(payment, data) {
  const { from, to, amount, paidOn } = payment;
  const how = `${formatTaka(amount)} by ${findMethod(payment).word} on ${shortDate(paidOn)}`;
  const who = from === data.myMemberId ? "I" : nameOf(from, data);
  return `Hi ${nameOf(to, data)}! ${who} sent you ${how} for "${data.group.name}", but Treatbee says it did not arrive. Can you please check again?`;
}

// The WhatsApp message when everybody has paid. No names and no invite link: people can send
// it to anyone. `site` is the address of Treatbee.
export function summaryText({ name, spent, bills, payments }, site) {
  const billWords = `${bills} ${bills === 1 ? "bill" : "bills"}`;
  const paid = payments > 0 ? ` and ${payments} ${payments === 1 ? "payment" : "payments"}` : "";
  return `"${name}": All square! We spent ${formatTaka(spent)} together, with ${billWords}${paid}. Nobody owes anything. ${site}`;
}

// The WhatsApp message to a person who has to pay me.
export const buzzText = (name, amount, group, joinLink) =>
  `Hi ${name}! When you have a minute, please send me ${formatTaka(amount)} for "${group.name}". You can see everything on Treatbee: ${joinLink}`;
