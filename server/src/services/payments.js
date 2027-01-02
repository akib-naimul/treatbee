const mongoose = require("mongoose");
const Member = require("../models/Member");
const Settlement = require("../models/Settlement");
const RuleError = require("../lib/RuleError");
const { peopleOfPayment } = require("../lib/leftPeople");
const { NEW_STATUS, mayDo, couldDo } = require("../lib/paymentRules");
const {
  getMembers,
  checkIsHere,
  lockActiveGroup,
  checkNobodyLeft,
  saveActivity,
} = require("./groups");

const CLOSED_MESSAGE = "This group is closed, so nobody can add or change payments now.";

// ---------- Small helpers ----------

// Is the saved payment the same as what the user sends now?
const isSamePayment = (saved, input) =>
  saved.from.equals(input.from) &&
  saved.to.equals(input.to) &&
  ["amount", "method", "paidOn", "note"].every((field) => saved[field] === input[field]);

// The part of a payment that we save in the history.
function toHistory(payment) {
  const { from, to, amount, method, paidOn, note, status } = payment;
  return { from, to, amount, method, paidOn, note, status };
}

const notAllowed = (message) => new RuleError(403, "NOT_ALLOWED", message);

// Why this member may not confirm, reject or cancel this payment.
function notAllowedMessage(action, payment) {
  if (action !== "cancel") {
    return "Only the person who got the money can confirm or reject this payment.";
  }
  if (payment.status === "pending") {
    return "Only the person who paid, or who recorded this payment, can cancel it now.";
  }
  return "Only the person who got the money can cancel a confirmed payment.";
}

// An error that also brings a payment. The controller sends it to the browser.
function paymentError(code, message, payment) {
  return Object.assign(new RuleError(409, code, message), { payment });
}

// Both people must be active members of this group.
async function checkPeople(groupId, { from, to }, session) {
  const memberIds = (await getMembers(groupId).session(session)).map((member) => member.id);
  if (!memberIds.includes(from) || !memberIds.includes(to)) {
    throw new RuleError(400, "PERSON_NOT_IN_GROUP", "Someone in this payment is not in the group.");
  }
}

// A payment between two merged people keeps its old ids, so my new id is not always in it.
// Was one of these two people me, before the merge?
async function wasMyPayment(actor, payment, session) {
  const oldMe = { _id: { $in: peopleOfPayment(payment) }, mergedInto: actor._id };
  return Boolean(await Member.exists(oldMe).session(session));
}

// ---------- Reading and changing payments ----------

// The payments for the group page: newest day first, then newest added first.
function getPayments(groupId) {
  return Settlement.find({ groupId, status: { $ne: "cancelled" } }).sort({
    paidOn: -1,
    createdAt: -1,
    _id: -1,
  });
}

// The changes below work in the same way as for bills. In one transaction:
// 1. find out if there is something to do, 2. lock the group, 3. save the payment and the history.
// If another request changes the group between 1 and 2, MongoDB runs the function again
// from the start. So what we read in step 1 is never old when we save.

// `isNew` is false if we saved this payment before, for example after a double tap.
async function addPayment(group, actor, { requestId, ...input }) {
  const isReceiver = actor.id === input.to;
  const isOwner = group.ownerMemberId.equals(actor._id);
  const mayRecord = isReceiver || isOwner || actor.id === input.from;

  return mongoose.connection.transaction(async (session) => {
    const saved = await Settlement.findOne({ groupId: group._id, requestId }).session(session);
    if (saved && isSamePayment(saved, input)) return { payment: saved, isNew: false };
    if (saved) {
      const message = "This payment was already saved before your last change.";
      throw paymentError("ALREADY_SAVED", message, saved);
    }

    if (!mayRecord) {
      // Maybe I am in this payment, but with an old id after a merge. These two checks say so.
      await checkIsHere(actor, session);
      await checkPeople(group._id, input, session);
      throw notAllowed(
        "Only the person who paid, who got the money, or who takes care of the group can record a payment.",
      );
    }
    await lockActiveGroup(group._id, actor, CLOSED_MESSAGE, session);
    await checkPeople(group._id, input, session);
    const payment = new Settlement({
      ...input,
      groupId: group._id,
      status: "pending",
      recordedBy: actor._id,
      requestId,
    });
    // The receiver says "I got the money", so nobody else has to answer.
    if (isReceiver) setConfirmed(payment, actor);
    await payment.save({ session });
    await savePaymentActivity("payment_recorded", actor, payment, { after: toHistory(payment) }, session);
    return { payment, isNew: true };
  });
}

// Confirm, reject or cancel. `action` is one of the three words in NEW_STATUS.
function changePayment(group, actor, paymentId, action) {
  return mongoose.connection.transaction(async (session) => {
    const payment = await findPayment(group, paymentId, session);
    const newStatus = NEW_STATUS[action];

    if (!couldDo(action, actor, payment)) {
      await checkIsHere(actor, session); // maybe it is my payment, but my id is old after a merge
      if (!(await wasMyPayment(actor, payment, session))) {
        throw notAllowed(notAllowedMessage(action, payment));
      }
    }
    // Already done, for example after a double tap. The history does not get a second line.
    if (payment.status === newStatus) return payment;
    if (!mayDo(action, actor, payment)) {
      const message = `This payment is already ${payment.status}. Here is the newest version.`;
      throw paymentError("PAYMENT_CHANGED", message, payment);
    }
    await lockActiveGroup(group._id, actor, CLOSED_MESSAGE, session);
    await checkNobodyLeft(group._id, peopleOfPayment(payment), "payment", session);

    const before = toHistory(payment);
    if (action === "confirm") setConfirmed(payment, actor);
    else payment.status = newStatus;
    await payment.save({ session });
    const change = { before, after: toHistory(payment) };
    await savePaymentActivity(`payment_${newStatus}`, actor, payment, change, session);
    return payment;
  });
}

function setConfirmed(payment, actor) {
  payment.set({ status: "confirmed", confirmedBy: actor._id, confirmedAt: new Date() });
}

// Find a payment of this group, never of another group.
async function findPayment(group, paymentId, session) {
  const payment =
    mongoose.isValidObjectId(paymentId) &&
    (await Settlement.findOne({ _id: paymentId, groupId: group._id }).session(session));
  if (!payment) throw new RuleError(404, "PAYMENT_NOT_FOUND", "We could not find this payment.");
  return payment;
}

// `change` is { after }, or { before, after }.
function savePaymentActivity(type, actor, payment, change, session) {
  return saveActivity(
    {
      groupId: payment.groupId,
      actorMemberId: actor._id,
      type,
      targetId: payment._id,
      ...change,
    },
    session,
  );
}

module.exports = { getPayments, addPayment, changePayment };
