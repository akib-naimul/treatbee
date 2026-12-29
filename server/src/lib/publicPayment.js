// The payment we show to the browser. We pick the fields one by one, so requestId is never sent.
// `canConfirm` also means: may I reject it?
function toPublicPayment(payment, { canConfirm, canCancel }) {
  return {
    id: payment.id,
    from: payment.from,
    to: payment.to,
    amount: payment.amount,
    method: payment.method,
    paidOn: payment.paidOn,
    note: payment.note,
    status: payment.status,
    recordedBy: payment.recordedBy,
    confirmedBy: payment.confirmedBy,
    confirmedAt: payment.confirmedAt,
    createdAt: payment.createdAt,
    canConfirm,
    canCancel,
  };
}

module.exports = { toPublicPayment };
