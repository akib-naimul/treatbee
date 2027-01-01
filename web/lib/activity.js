// The page "Activity": the sentence and the link of each line, and how the pages of 30 lines
// become one list.
import { momentDay } from "@/lib/dates";
import { nameOf, smallName } from "@/lib/expenses";
import { formatTaka } from "@/lib/money";

// ---------- One line ----------

// What happened, in one sentence, like "Sadia added Seafood dinner, ৳4,850".
// `group` has the names: { myMemberId, members, mergedMembers }.
export function lineText({ type, actorMemberId, targetId, before, after }, group) {
  const who = nameOf(actorMemberId, group);
  if (type.startsWith("payment_")) return `${who} ${paymentText(type, actorMemberId, after, group)}`;
  if (type.startsWith("expense_")) return `${who} ${billText(type, before, after)}`;

  const isAboutActor = actorMemberId === targetId;
  const target = smallName(targetId, group);
  if (type === "group_created") return `${who} made the group`;
  if (type === "group_renamed") {
    return `${who} renamed the group from "${before.name}" to "${after.name}"`;
  }
  if (type === "group_closed") return `${who} closed the group`;
  if (type === "group_reopened") return `${who} opened the group again`;
  if (type === "link_reset") return `${who} made a new invite link`;
  if (type === "member_joined") return `${who} joined`;
  if (type === "member_added") return `${who} added ${target}`;
  if (type === "member_left") return `${who} left the group`;
  if (type === "member_removed") return `${who} removed ${target}`;
  if (type === "member_came_back") return `${who} came back`;
  if (type === "member_brought_back") return `${who} brought back ${target}`;
  if (type === "people_merged") {
    return `${who} merged two people: ${before.name} is now ${after.name}`;
  }
  if (type === "owner_changed") {
    return `${nameOf(targetId, group)} ${target === "you" ? "take" : "takes"} care of the group now`;
  }
  if (type === "member_renamed") {
    const names = `from ${before.name} to ${after.name}`;
    if (target === "you") return `${who} changed your name ${names}`;
    return isAboutActor
      ? `${before.name} is called ${after.name} now`
      : `${who} renamed ${before.name} to ${after.name}`;
  }
  if (type === "member_disconnected") {
    // The name stays in the group, only the person behind it is gone. The person can do it too,
    // with "That's not me".
    return isAboutActor ? `${who} disconnected` : `${who} disconnected ${target}`;
  }
  return `${who} changed something`; // a new kind of line that this page does not know yet
}

// The person for the circle of a line. Mostly who did it, but "Rafi takes care of the group now" is
// about Rafi.
export const personOfLine = ({ type, actorMemberId, targetId }) =>
  type === "owner_changed" ? targetId : actorMemberId;

function billText(type, before, after) {
  const { title, amount } = after || before;
  const bill = `${title}, ${formatTaka(amount)}`;
  if (type === "expense_added") return `added ${bill}`;
  if (type === "expense_deleted") return `deleted ${bill}`;
  if (type === "expense_restored") return `restored ${bill}`;
  if (before.amount === amount) return `changed ${title}`;
  return `changed ${title} from ${formatTaka(before.amount)} to ${formatTaka(amount)}`;
}

function paymentText(type, actorId, { from, to, amount }, group) {
  const payer = smallName(from, group);
  const receiver = smallName(to, group);
  const money = formatTaka(amount);

  if (type === "payment_rejected") {
    const say = actorId === group.myMemberId ? "say" : "says";
    return `${say} ${money} from ${payer} did not arrive`;
  }
  if (type === "payment_cancelled") {
    // Leave out the person who did it: "Nusrat took back the payment of ৳4,920 to Rafi".
    const fromText = actorId === from ? "" : ` from ${payer}`;
    const toText = actorId === to ? "" : ` to ${receiver}`;
    return `took back the payment of ${money}${fromText}${toText}`;
  }
  // The receiver confirmed it, or recorded it. Both mean "I got the money".
  if (actorId === to) return `got ${money} from ${payer}`;
  if (actorId === from) return `paid ${receiver} ${money}`;
  return `recorded that ${payer} paid ${receiver} ${money}`;
}

// The page of the bill, the payment or the group. `lines` is the whole list: a payment that was
// taken back has no page any more. That line is newer, so it is always in the list too.
export function lineHref({ type, groupId, targetId }, lines) {
  const path = `/groups/${groupId}`;
  if (type.startsWith("expense_")) return `${path}/expenses/${targetId}`;
  if (!type.startsWith("payment_")) return path;
  const isTakenBack = lines.some(
    (line) => line.type === "payment_cancelled" && line.targetId === targetId,
  );
  return isTakenBack ? `${path}/settle` : `${path}/payments/${targetId}`;
}

// ---------- The whole list ----------

// Put the lines in blocks: [{ day: "Today", lines }, { day: "25 Dec", lines }]
export function toBlocks(lines) {
  const blocks = [];
  for (const line of lines) {
    const name = momentDay(line.createdAt); // "today"
    const day = name[0].toUpperCase() + name.slice(1);
    if (blocks.at(-1)?.day !== day) blocks.push({ day, lines: [] });
    blocks.at(-1).lines.push(line);
  }
  return blocks;
}

// The time of the newest line, or null. Two lines from the same moment can have their times in
// the other order, so we look at all of them.
export const newestTime = (lines) =>
  lines.reduce((newest, line) => (newest > line.createdAt ? newest : line.createdAt), null);

// All lines that we have, newest first, and the groups with the names. `holes` are the places where
// the server has more lines that we do not have yet: the id of the line above each hole.
export const EMPTY_LIST = { lines: [], groups: {}, holes: [] };

// Add one answer of GET /activity to the list. It never removes older lines, and no line is there
// twice. `before` is the id that we asked for, or null for the newest lines.
// Ids go up over time, and they are all texts of the same length, so we can compare them with <.
export function addPage(list, { lines, groups, hasMore }, before = null) {
  const last = lines.at(-1)?.id;
  const isInAnswer = (id) => lines.some((line) => line.id === id);
  // Is this id in the part of the list that the answer is about?
  const isCovered = (id) => (!before || id < before) && (!hasMore || id >= last);

  // The server does not send this line any more, so I am not in its group now. Hide the group.
  const lostGroups = list.lines
    .filter(({ id }) => isCovered(id) && !isInAnswer(id))
    .map((line) => line.groupId);
  const oldLines = list.lines.filter(
    ({ id, groupId }) => !isInAnswer(id) && !lostGroups.includes(groupId),
  );

  const holes = list.holes.filter((id) => (before && id > before) || (hasMore && id <= last));
  // We do not know what is below the last line, unless we had this line already.
  if (hasMore && !list.lines.some(({ id }) => id === last)) holes.push(last);

  return {
    lines: [...oldLines, ...lines].sort((a, b) => (a.id < b.id ? 1 : -1)),
    groups: { ...list.groups, ...Object.fromEntries(groups.map((group) => [group.id, group])) },
    holes,
  };
}

// The hole at the end of the list is for "Show older". A hole between two lines comes when more than
// 30 new lines arrive at once, and the page fills it by itself.
const isAtEnd = (hole, lines) => !lines.some(({ id }) => id < hole);
export const findEnd = ({ holes, lines }) => holes.find((hole) => isAtEnd(hole, lines));
export const findGap = ({ holes, lines }) => holes.find((hole) => !isAtEnd(hole, lines));
