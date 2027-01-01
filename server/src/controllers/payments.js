const { z } = require("zod");
const { getAllMembers } = require("../services/groups");
const { addPayment, changePayment } = require("../services/payments");
const { amount, memberId, note, plainDate, requestId, sendInputError } = require("../lib/input");
const { getLeftIds } = require("../lib/leftPeople");
const { canConfirm, canCancel } = require("../lib/paymentRules");
const { toPublicPayment } = require("../lib/publicPayment");

// ---------- What the browser may send ----------

const paymentInput = z
  .object(
    {
      requestId,
      from: memberId,
      to: memberId,
      amount,
      method: z.enum(["cash", "bkash", "nagad", "card", "bank"], "Please choose how it was paid."),
      paidOn: plainDate,
      note,
    },
    "Please send the payment.",
  )
  .refine(({ from, to }) => from !== to, "Please choose two different people.");

// ---------- Routes ----------

// The payment as this member may see it.
async function forMe({ group, member }, payment) {
  const leftIds = getLeftIds(await getAllMembers(group._id));
  return toPublicPayment(payment, {
    canConfirm: canConfirm(group, member, payment, leftIds),
    canCancel: canCancel(group, member, payment, leftIds),
  });
}

// Some errors also bring the saved payment, so the page can show it. Other errors go on.
async function sendPaymentError(req, res, error) {
  if (!error.payment) throw error;
  const { status, code, message, payment } = error;
  res.status(status).json({ error: { code, message }, payment: await forMe(req, payment) });
}

async function postPayment(req, res) {
  const input = paymentInput.safeParse(req.body);
  if (!input.success) return sendInputError(res, input);

  try {
    const { payment, isNew } = await addPayment(req.group, req.member, input.data);
    res.status(isNew ? 201 : 200).json({ payment: await forMe(req, payment) });
  } catch (error) {
    await sendPaymentError(req, res, error); // ALREADY_SAVED
  }
}

// Makes the function for one route. `action` is "confirm", "reject" or "cancel".
function postChange(action) {
  return async function changeOnePayment(req, res) {
    try {
      const payment = await changePayment(req.group, req.member, req.params.settlementId, action);
      res.json({ payment: await forMe(req, payment) });
    } catch (error) {
      await sendPaymentError(req, res, error); // PAYMENT_CHANGED
    }
  };
}

module.exports = { postPayment, postChange };
