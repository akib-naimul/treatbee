// Small texts about bills, used on every page that shows a bill.
import { dayName } from "@/lib/dates";
import { formatTaka } from "@/lib/money";

// The name of a member, or "You" for me.
export function nameOf(memberId, { members, myMemberId }) {
  if (memberId === myMemberId) return "You";
  return members.find((member) => member.id === memberId)?.name || "Someone";
}

// The same inside a sentence: "you", not "You".
export function smallName(memberId, data) {
  const name = nameOf(memberId, data);
  return name === "You" ? "you" : name;
}

// "You paid, today" or "Rafi and 1 more paid, yesterday"
export function paidText({ payers, date }, group) {
  const names = payers.map((payer) => nameOf(payer.memberId, group));
  const first = names.includes("You") ? "You" : names[0];
  const others = names.length > 1 ? ` and ${names.length - 1} more` : "";
  return `${first}${others} paid, ${dayName(date)}`;
}

// "My treat", "Rafi's treat" or "Our treat"
export function treatText(payers, group) {
  if (payers.length !== 1) return "Our treat";
  const name = nameOf(payers[0].memberId, group);
  return name === "You" ? "My treat" : `${name}'s treat`;
}

// "your share ৳250" or "not your bill"
export function shareText({ payers, splits }, { myMemberId }) {
  const isMine = (row) => row.memberId === myMemberId;
  const mySplit = splits.find(isMine);
  // I paid, but only for the others. It is my bill, and my share is 0.
  if (!mySplit && !payers.some(isMine)) return "not your bill";
  return `your share ${formatTaka(mySplit ? mySplit.amount : 0)}`;
}

// The WhatsApp message to the person who added a bill.
export const askText = (name, { title, amount }, group) =>
  `Hi ${name}! Can you tell me more about "${title}" (${formatTaka(amount)}) in our group "${group.name}" on Treatbee?`;
