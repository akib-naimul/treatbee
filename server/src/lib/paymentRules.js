const { hasLeft, peopleOfPayment } = require("./leftPeople");

// Who may do what with a payment. These functions only look, they change nothing.
// `actor` is the member who wants to do something.

// The status of a payment after each action.
const NEW_STATUS = { confirm: "confirmed", reject: "rejected", cancel: "cancelled" };

const isReceiver = (actor, payment) => payment.to.equals(actor._id);

// The payer, or the person who told the app about the payment.
const isPayerOrRecorder = (actor, payment) =>
  payment.from.equals(actor._id) || payment.recordedBy.equals(actor._id);

// May this member do it now? `action` is "confirm", "reject" or "cancel".
function mayDo(action, actor, payment) {
  if (payment.status === "pending") {
    return action === "cancel" ? isPayerOrRecorder(actor, payment) : isReceiver(actor, payment);
  }
  if (payment.status === "confirmed") return action === "cancel" && isReceiver(actor, payment);
  return false; // a rejected or cancelled payment never changes again
}

// Could this member do it before the payment got its status? Then the page was only old,
// or it is the same tap twice. If not, this action was never for this member.
function couldDo(action, actor, payment) {
  if (payment.status === "pending") return mayDo(action, actor, payment);
  return isReceiver(actor, payment) || (action === "cancel" && isPayerOrRecorder(actor, payment));
}

// In a closed group nothing can change, and also nothing with somebody who left.
const canChange = (group, payment, leftIds) =>
  group.status === "active" && !hasLeft(peopleOfPayment(payment), leftIds);

// For the page: show "I got it" and "I did not get it"? `leftIds` comes from getLeftIds.
const canConfirm = (group, actor, payment, leftIds) =>
  canChange(group, payment, leftIds) && mayDo("confirm", actor, payment);

// For the page: show "Cancel"?
const canCancel = (group, actor, payment, leftIds) =>
  canChange(group, payment, leftIds) && mayDo("cancel", actor, payment);

module.exports = { NEW_STATUS, mayDo, couldDo, canConfirm, canCancel };
