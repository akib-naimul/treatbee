// One line of the page "Activity". We pick the fields one by one, so nothing else that is saved
// in the history is ever sent, like the note of a bill.

const billFields = ({ title, amount }) => ({ title, amount });
const paymentFields = ({ from, to, amount }) => ({ from, to, amount });
const nameFields = ({ name }) => ({ name });

// The old and the new values that the sentence needs. Most lines about people and groups need none.
function toPublicValues({ type, before, after }) {
  if (type.startsWith("expense_")) {
    return { before: before && billFields(before), after: after && billFields(after) };
  }
  if (type.startsWith("payment_")) return { after: paymentFields(after) };
  if (["group_renamed", "member_renamed", "people_merged"].includes(type)) {
    return { before: nameFields(before), after: nameFields(after) };
  }
  return {};
}

function toPublicActivity(line) {
  return {
    id: line._id,
    groupId: line.groupId,
    type: line.type,
    actorMemberId: line.actorMemberId,
    targetId: line.targetId,
    createdAt: line.createdAt,
    ...toPublicValues(line),
  };
}

module.exports = { toPublicActivity };
