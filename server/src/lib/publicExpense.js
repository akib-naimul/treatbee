// The bill we show to the browser. We pick the fields one by one, so requestId and
// splitSeed are never sent. `canEdit` tells the page if it may show "Edit" and "Delete".
function toPublicExpense(expense, canEdit) {
  return {
    id: expense.id,
    title: expense.title,
    date: expense.date,
    note: expense.note,
    amount: expense.amount,
    payers: expense.payers.map(({ memberId, amount }) => ({ memberId, amount })),
    splitType: expense.splitType,
    splits: expense.splits.map(({ memberId, amount, weight }) => ({ memberId, amount, weight })),
    createdBy: expense.createdBy,
    version: expense.version,
    createdAt: expense.createdAt,
    canEdit,
  };
}

module.exports = { toPublicExpense };
