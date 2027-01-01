// Small texts and rules about the people of a group. `data` is the answer of GET /groups/:id.
import { nameOf, smallName } from "@/lib/expenses";
import { formatTaka } from "@/lib/money";
import { isWaiting } from "@/lib/payments";

// The name as a title: "You (Nusrat)", "Rafi" or "Sadia (left)"
export const titleOf = ({ id, name }, data) =>
  id === data.myMemberId ? `You (${name})` : nameOf(id, data);

// "Started this group", "Takes care of this group", "Joined" or "Hasn't joined yet"
export function roleText({ id, joined }, { group, members, formerMembers }) {
  if (id !== group.ownerMemberId) return joined ? "Joined" : "Hasn't joined yet";
  // Ids go up over time, so the first person ever started the group. If that is not the owner,
  // the first one left and gave the group to somebody else.
  const isFirst = [...members, ...formerMembers].every((other) => other.id >= id);
  return isFirst ? "Started this group" : "Takes care of this group";
}

// "You owe ৳470", "Rafi gets back ৳515" or "Sadia is square"
export function balanceText(id, amount, data) {
  const isMe = id === data.myMemberId;
  const name = nameOf(id, data);
  if (amount === 0) return `${name} ${isMe ? "are" : "is"} square`;
  const words = amount > 0 ? ["get back", "gets back"] : ["owe", "owes"];
  return `${name} ${isMe ? words[0] : words[1]} ${formatTaka(Math.abs(amount))}`;
}

// The people who can take care of the group when I, the owner, leave.
export const findNewOwners = ({ members, myMemberId }) =>
  members.filter(({ id, joined }) => joined && id !== myMemberId);

// Why this person cannot leave now: { text, page, linkText }, or null. `page` is where to fix it.
// The server has the same rules.
export function whyStay({ id, name }, data) {
  const { group, balances, payments, myMemberId } = data;
  const isMe = id === myMemberId;
  if (group.status === "closed") {
    return { text: `This group is closed, so ${isMe ? "you cannot" : "nobody can"} leave it now.` };
  }
  if (id === group.ownerMemberId && findNewOwners(data).length === 0) {
    const text = "Nobody else has joined, so you cannot leave. You can close or delete the group.";
    return { text, page: "settings", linkText: "Group settings" };
  }

  const toSettle = { page: "settle", linkText: "Settle up" };
  const after = isMe ? "After that you can leave." : `After that you can remove ${name}.`;
  const { amount } = balances.find((row) => row.memberId === id);
  if (amount !== 0) {
    const words = amount > 0 ? ["get", "gets"] : ["owe", "owes"];
    const who = isMe ? `You still ${words[0]}` : `${name} still ${words[1]}`;
    return { ...toSettle, text: `${who} ${formatTaka(Math.abs(amount))}. ${after}` };
  }

  // A "no" to a payment changes the balance, so first there must be an answer. Somebody who has
  // not joined cannot answer, so we do not wait for them.
  const waiting = payments.find(
    (payment) => [payment.from, payment.to].includes(id) && isWaiting(payment, data),
  );
  if (waiting) {
    const receiver = nameOf(waiting.to, data);
    const has = receiver === "You" ? "have" : "has";
    const what = `a payment of ${formatTaka(waiting.amount)} from ${smallName(waiting.from, data)}`;
    return { ...toSettle, text: `${receiver} still ${has} to answer ${what}. ${after}` };
  }
  return null;
}
