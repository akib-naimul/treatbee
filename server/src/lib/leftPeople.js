// People who left still have their old bills and payments. Those can never change any more,
// because a person who left must stay at 0. These functions only look, they change nothing.

// The ids of the people who left, as text. `members` must be all people of the group.
const getLeftIds = (members) =>
  new Set(members.filter((member) => member.status === "left").map((member) => String(member._id)));

const peopleOfBill = ({ payers, splits }) => [...payers, ...splits].map((row) => row.memberId);
const peopleOfPayment = ({ from, to }) => [from, to];

// Is one of these people gone? `leftIds` comes from getLeftIds.
const hasLeft = (memberIds, leftIds) => memberIds.some((id) => leftIds.has(String(id)));

module.exports = { getLeftIds, peopleOfBill, peopleOfPayment, hasLeft };
