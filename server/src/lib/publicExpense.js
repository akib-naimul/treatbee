// What we show to the browser. We pick the fields one by one, so requestId is never sent.

// What the user typed, and the shares. The bill has these fields, and also "before" and
// "after" in the history.
function toPublicFields({ title, date, note, amount, payers, splitType, splits }) {
  return {
    title,
    date,
    note,
    amount,
    payers: payers.map((payer) => ({ memberId: payer.memberId, amount: payer.amount })),
    splitType,
    splits: splits.map((split) => ({
      memberId: split.memberId,
      amount: split.amount,
      weight: split.weight,
    })),
  };
}

// `canEdit` tells the page if it may show "Edit" and "Delete".
function toPublicExpense(expense, canEdit) {
  return {
    id: expense.id,
    ...toPublicFields(expense),
    createdBy: expense.createdBy,
    version: expense.version,
    createdAt: expense.createdAt,
    canEdit,
  };
}

// One line of the history. Only a change needs the old and the new values: for "added",
// "deleted" and "restored" the page shows only who did it and when.
function toPublicHistory({ id, type, actorMemberId, createdAt, before, after }) {
  const line = { id, type, actorMemberId, createdAt };
  if (type !== "expense_changed") return line;
  return { ...line, before: toPublicFields(before), after: toPublicFields(after) };
}

module.exports = { toPublicExpense, toPublicHistory };
