// Small texts about bills, used on every page that shows a bill.
import { dayName } from "@/lib/dates";
import { formatTaka } from "@/lib/money";

// A person of the group, also somebody who left or was merged. "Activity" has no formerMembers:
// there `members` also has the people who left.
export const findPerson = (memberId, { members, formerMembers = [], mergedMembers = [] }) =>
  [...members, ...formerMembers, ...mergedMembers].find((person) => person.id === memberId);

// The first one of these people who left the group, if there is one.
export const findLeft = (memberIds, { formerMembers = [] }) =>
  formerMembers.find((person) => memberIds.includes(person.id));

// This person was merged into another one. Only the old history still has this name.
export const findMerged = (memberId, { mergedMembers = [] }) =>
  mergedMembers.find((person) => person.id === memberId);

// The name of a person, "You" for me, "Nusrat (left)" for somebody who left, or
// "Tanvir R (merged)" for somebody who is another person now.
export function nameOf(memberId, data) {
  if (memberId === data.myMemberId) return "You";
  const name = findPerson(memberId, data)?.name || "Someone";
  if (findMerged(memberId, data)) return `${name} (merged)`;
  return findLeft([memberId], data) ? `${name} (left)` : name;
}

// The same inside a sentence: "you", not "You".
export function smallName(memberId, data) {
  const name = nameOf(memberId, data);
  return name === "You" ? "you" : name;
}

// Why a bill or a payment can never change now, or "". A person who left must stay at 0.
// `what` is "bill" or "payment". The server says the same.
export function frozenText(memberIds, what, data) {
  const person = findLeft(memberIds, data);
  return person ? `${person.name} has left the group, so this ${what} cannot change any more.` : "";
}

export const peopleOfBill = ({ payers, splits }) =>
  [...payers, ...splits].map((row) => row.memberId);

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
