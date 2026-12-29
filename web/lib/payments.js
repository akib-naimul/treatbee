// Small texts about payments, used on every page that shows a payment.
import { dayName } from "@/lib/dates";
import { nameOf, smallName } from "@/lib/expenses";
import { formatTaka } from "@/lib/money";

// The ways to pay, in the order of the buttons. The ids are the same as on the server.
export const METHODS = [
  { id: "bkash", label: "bKash" },
  { id: "nagad", label: "Nagad" },
  { id: "cash", label: "Cash" },
  { id: "card", label: "Card" },
  { id: "bank", label: "Bank" },
];

// "You pay Rafi", "Tanvir pays you" or "Nusrat pays Rafi"
export function payText({ from, to }, data) {
  const verb = from === data.myMemberId ? "pay" : "pays";
  return `${nameOf(from, data)} ${verb} ${smallName(to, data)}`;
}

// "You paid Rafi", "Tanvir paid you" or "Nusrat paid Rafi"
export const paidWhomText = ({ from, to }, data) =>
  `${nameOf(from, data)} paid ${smallName(to, data)}`;

// "bKash, today" or "Cash, 25 Dec"
export const howAndWhenText = ({ method, paidOn }) =>
  `${METHODS.find(({ id }) => id === method).label}, ${dayName(paidOn)}`;

const hasJoined = (memberId, { members }) =>
  members.find((member) => member.id === memberId)?.joined;

// Why a payment is still pending.
export function waitingText({ to }, data) {
  if (!hasJoined(to, data)) return `${nameOf(to, data)} isn't on Treatbee yet`;
  return `Waiting for ${smallName(to, data)} to confirm`;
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

// The WhatsApp message to a person who has to pay me.
export const buzzText = (name, amount, group, joinLink) =>
  `Hi ${name}! When you have a minute, please send me ${formatTaka(amount)} for "${group.name}". You can see everything on Treatbee: ${joinLink}`;
