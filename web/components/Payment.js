"use client"; // this part runs in the browser

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import BackLink from "@/components/BackLink";
import ConfirmDialog from "@/components/ConfirmDialog";
import FormMessage from "@/components/FormMessage";
import GroupNotFound from "@/components/GroupNotFound";
import LoadStatus from "@/components/LoadStatus";
import Message from "@/components/Message";
import PayCircles from "@/components/PayCircles";
import PersonCircle from "@/components/PersonCircle";
import { api } from "@/lib/api";
import { frozenText, nameOf } from "@/lib/expenses";
import { formatTaka } from "@/lib/money";
import { prepareData } from "@/lib/nextPage";
import { mayRecord } from "@/lib/paymentForm";
import {
  askAgainText,
  byText,
  hasJoined,
  paidWhomText,
  questionText,
  statusText,
} from "@/lib/payments";
import { setSavedMessage } from "@/lib/savedMessage";
import { useLoad } from "@/lib/useLoad";

// One payment: a question if I must answer it, and only its details if not.
export default function Payment({ groupId, paymentId }) {
  const router = useRouter();
  const path = `/groups/${encodeURIComponent(groupId)}`;
  const { data, error, setData, tryAgain } = useLoad(path, { refresh: true });
  const [message, setMessage] = useState({ text: "" }); // somebody was faster than me
  const [wasHere, setWasHere] = useState(false); // true after we saw this payment once

  const payment = data?.payments.find(({ id }) => id === paymentId);
  if (payment && !wasHere) setWasHere(true); // React runs this function again at once, only one time

  if (error?.code === "GROUP_NOT_FOUND") return <GroupNotFound />;

  // `action` is "confirm", "reject" or "cancel". `text` is what "Settle up" says after it.
  async function send(action, text) {
    router.prefetch(`${path}/settle`); // the next page, but not its data: nothing is saved yet
    try {
      await api(`${path}/settlements/${payment.id}/${action}`, { method: "POST" });
    } catch (problem) {
      if (problem.code !== "PAYMENT_CHANGED") throw problem; // the button shows it
      const newData = await api(path);
      // Show the newest version at once. The button I tapped goes away with it.
      flushSync(() => {
        setData(newData);
        setMessage({ text: problem.message });
      });
      return;
    }
    setSavedMessage(text);
    await prepareData(path, `${path}/link`);
    router.replace(`${path}/settle`);
  }

  if (payment?.canConfirm) {
    return <Question payment={payment} data={data} path={path} onSend={send} />;
  }

  function content() {
    if (!data) return <LoadStatus error={error} tryAgain={tryAgain} />;
    if (payment) return <Details payment={payment} data={data} path={path} onSend={send} />;
    return (
      <FormMessage
        message={
          wasHere
            ? "This payment was taken back."
            : "We could not find this payment. Maybe it was taken back."
        }
        href={`${path}/settle`}
        linkText="Go to Settle up"
      />
    );
  }

  return (
    <main className="page pt-6">
      <BackLink href={`${path}/settle`} text="Settle up" />
      {payment && message.text && <Message message={message} />}
      <div className="mt-6">{content()}</div>
    </main>
  );
}

// The payment waits for my answer: the whole page is yellow.
function Question({ payment, data, path, onSend }) {
  const sending = useRef(false); // changes at once, so a double tap cannot send twice
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const payer = data.members.find(({ id }) => id === payment.from);
  const name = nameOf(payment.from, data);
  // Only a person with an account sees the "no" in the app.
  const payerSeesIt = hasJoined(payment.from, data);
  const noText = payerSeesIt
    ? `If you say no, ${name} is asked to check again.`
    : "If you say no, this payment does not count any more.";
  const afterNo = payerSeesIt
    ? `Saved. ${name} is asked to check again.`
    : "Saved. This payment does not count any more.";

  async function answer(action, text) {
    if (sending.current) return;
    sending.current = true;
    try {
      await onSend(action, text); // it worked: another page opens, so no more taps
    } catch (problem) {
      sending.current = false;
      throw problem;
    }
  }

  async function sayYes() {
    setBusy(true);
    setError("");
    try {
      await answer("confirm", `Saved. You got ${formatTaka(payment.amount)} from ${name}.`);
    } catch (problem) {
      setError(problem.message);
      setBusy(false);
    }
  }

  return (
    // The whole height of the screen, without the space for the notch above it.
    <div className="min-h-[calc(100dvh-env(safe-area-inset-top))] bg-sun">
      <main className="page pt-6">
        <BackLink href={`${path}/settle`} text="Settle up" />
        <div className="mt-6">
          <PersonCircle name={payer?.name || name} joined={payer?.joined} big />
        </div>
        <h1 className="page-title mt-4 wrap-anywhere">{questionText(payment, data)}</h1>
        <Facts payment={payment} data={data} />

        {error && (
          <p role="alert" className="mt-6 font-bold wrap-anywhere">
            {error}
          </p>
        )}
        <button type="button" className="button button-main mt-8" onClick={sayYes}>
          {busy ? "One moment..." : "Yes, I got it"}
        </button>
        <div className="mt-3">
          <ConfirmDialog
            openText="No, I didn't"
            openClass="button button-second"
            title="Did the money not arrive?"
            text={`${noText} You cannot change this answer later.`}
            confirmText="No, it did not arrive"
            onConfirm={() => answer("reject", afterNo)}
          />
        </div>
        <p className="mt-4 wrap-anywhere">{noText} Nothing is deleted.</p>
      </main>
    </div>
  );
}

// The amount, how and when, the note, and who recorded it.
function Facts({ payment, data }) {
  const amount = formatTaka(payment.amount);
  const { recordedBy, from, note } = payment;
  return (
    <>
      <div className="@container mt-2">
        {/* 84px. Long amounts get smaller: 1cqw is 1% of the width of this box ("@container"). */}
        <p
          className="font-display leading-tight font-extrabold"
          style={{ fontSize: `min(5.25rem, ${150 / amount.length}cqw)` }}
        >
          {amount}
        </p>
      </div>
      <p className="mt-1 text-lg font-bold">{byText(payment)}</p>
      {note && <p className="mt-3 whitespace-pre-line wrap-anywhere">{note}</p>}
      {recordedBy !== from && (
        <p className="mt-3 wrap-anywhere">{nameOf(recordedBy, data)} recorded this</p>
      )}
    </>
  );
}

// The payment for everybody who has nothing to answer.
function Details({ payment, data, path, onSend }) {
  const { from, to, recordedBy, status } = payment;
  const { group, myMemberId } = data;
  const isMine = from === myMemberId || recordedBy === myMemberId;
  // In a closed group, or if one of the two left, it cannot be recorded again.
  const mustCheck =
    status === "rejected" && isMine && group.status !== "closed" && mayRecord(payment, data);
  const what = `${paidWhomText(payment, data)} ${formatTaka(payment.amount)}`;
  // A rejected payment never changes, so there it needs no reason.
  const frozen = status === "rejected" ? "" : frozenText([from, to], "payment", data);

  return (
    <>
      <PayCircles from={from} to={to} data={data} />
      <h1 className="page-title mt-4 wrap-anywhere">{paidWhomText(payment, data)}</h1>
      <Facts payment={payment} data={data} />
      {/* A screen reader also says it when a refresh changes it. */}
      <p role="status" className="mt-6 text-lg font-bold wrap-anywhere">
        {statusText(payment, data)}
      </p>
      {frozen && <p className="mt-2 wrap-anywhere">{frozen}</p>}

      {mustCheck && (
        <>
          <p className="mt-2 wrap-anywhere">
            Please check with {nameOf(to, data)}. If the money was sent, record it again.
          </p>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(askAgainText(payment, data))}`}
            target="_blank"
            rel="noopener noreferrer"
            className="button button-main mt-6 rounded-[1.75rem] py-3 wrap-anywhere"
          >
            Ask {nameOf(to, data)}
          </a>
          <Link href={`${path}/pay?from=${from}&to=${to}`} className="button button-second mt-3">
            Record it again
          </Link>
        </>
      )}

      {status === "confirmed" && payment.canCancel && (
        <div className="mt-4">
          <ConfirmDialog
            openText="This was a mistake"
            openClass="text-link"
            title="Was this a mistake?"
            text={`${what}. After this it does not count any more, and the balance goes back.`}
            confirmText="Yes, it was a mistake"
            onConfirm={() => onSend("cancel", "Taken back. This payment does not count any more.")}
          />
        </div>
      )}
    </>
  );
}
