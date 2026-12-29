"use client"; // this part runs in the browser

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import BackLink from "@/components/BackLink";
import ConfirmDialog from "@/components/ConfirmDialog";
import GroupNotFound from "@/components/GroupNotFound";
import LoadStatus from "@/components/LoadStatus";
import PayCircles from "@/components/PayCircles";
import { api } from "@/lib/api";
import { nameOf } from "@/lib/expenses";
import { formatTaka } from "@/lib/money";
import { mayRecord } from "@/lib/paymentForm";
import { buzzText, howAndWhenText, paidWhomText, payText, waitingText } from "@/lib/payments";
import { getSavedMessage, setSavedMessage } from "@/lib/savedMessage";
import { useLoad } from "@/lib/useLoad";

export default function SettleUp({ groupId }) {
  const path = `/groups/${encodeURIComponent(groupId)}`;
  const { data, error, setData, tryAgain } = useLoad(path, { refresh: true });
  // Only for "Buzz". If it fails, the page works without that button.
  const linkLoad = useLoad(`${path}/link`, { refresh: true });
  const link = linkLoad.data;

  // What just happened: { text }. At the start it is from the page where I saved a payment.
  const [message, setMessage] = useState(() => ({ text: getSavedMessage() }));
  useEffect(() => setSavedMessage(""), []); // show it only once

  if (error?.code === "GROUP_NOT_FOUND") return <GroupNotFound />;

  // Wait for both. If "Buzz" came later, it would push "I got it" away under my finger.
  if (!data || (!link && !linkLoad.error)) {
    return (
      <main className="page pt-6">
        <BackLink href={path} text="Back to the group" />
        <div className="mt-4">
          <LoadStatus error={error} tryAgain={tryAgain} />
        </div>
      </main>
    );
  }

  const { group, myMemberId, members, suggestedPayments } = data;
  const isClosed = group.status === "closed";
  const waiting = data.payments.filter((payment) => payment.status === "pending");

  // My own payments come first.
  const isMine = ({ from, to }) => from === myMemberId || to === myMemberId;
  const mine = suggestedPayments.filter(isMine);
  const others = suggestedPayments.filter((payment) => !isMine(payment));

  // "Take it back", and then load the page again.
  async function takeBack(payment) {
    let text = "Taken back. This payment does not count any more.";
    try {
      await api(`${path}/settlements/${payment.id}/cancel`, { method: "POST" });
    } catch (problem) {
      if (problem.code !== "PAYMENT_CHANGED") throw problem; // the dialog shows it
      text = problem.message; // somebody was faster, for example Rafi just confirmed it
    }
    const newData = await api(path);
    // The row with the button goes away, so the message gets the focus.
    flushSync(() => {
      setData(newData);
      setMessage({ text });
    });
  }

  return (
    <main className="page pt-6">
      {/* "flex" lets a long group name get shorter, so it never makes the page wider. */}
      <div className="flex">
        <BackLink href={path} text={group.name} />
      </div>
      {message.text && <Message message={message} />}
      <Title data={data} isWaiting={waiting.length > 0} />

      {suggestedPayments.length > 0 && (
        // Safari forgets that this is a list when it has no dots, so we say it with role.
        <ul role="list" className="mt-6">
          {mine.map((payment) => (
            <MyPayment
              key={payment.from + payment.to}
              payment={payment}
              data={data}
              path={path}
              link={link}
            />
          ))}
          {others.map((payment) => (
            <OtherPayment
              key={payment.from + payment.to}
              payment={payment}
              data={data}
              path={path}
            />
          ))}
        </ul>
      )}

      {waiting.length > 0 && (
        <>
          <h2 className="mt-8 font-display text-2xl font-bold">Waiting for an answer</h2>
          <ul role="list" className="mt-2 divide-y divide-line">
            {waiting.map((payment) => (
              <WaitingPayment
                key={payment.id}
                payment={payment}
                data={data}
                onTakeBack={() => takeBack(payment)}
              />
            ))}
          </ul>
        </>
      )}

      {!isClosed && members.length > 1 && (
        <Link href={`${path}/pay`} className="text-link mt-6">
          Record another payment
        </Link>
      )}
      {!isClosed && (
        <p className="mt-4">Pay in cash, bKash, Nagad, card or bank. Then record it here.</p>
      )}
    </main>
  );
}

// It gets the focus, so a screen reader reads it and the keyboard goes on from here.
function Message({ message }) {
  const box = useRef(null);
  useEffect(() => box.current.focus(), [message]);

  return (
    <p
      ref={box}
      tabIndex={-1}
      className="mt-4 rounded-[14px] border-[1.5px] border-ink px-5 py-3 font-bold wrap-anywhere"
    >
      {message.text}
    </p>
  );
}

// The title says how far we are, and the text below it says a bit more.
function Title({ data, isWaiting }) {
  const count = data.suggestedPayments.length;
  const bills = data.expenses.length;
  let title;
  let text;

  if (count > 0) {
    title = `${count} ${count === 1 ? "payment" : "payments"} and everyone is square`;
    if (bills > 0) {
      const which = bills === 1 ? "the bill" : `all ${bills} bills`;
      text = `Treatbee finds a short way to clear ${which}.`;
    }
  } else if (data.isAllSquare) {
    title = "All square";
    text = "Everyone has paid";
  } else if (isWaiting) {
    title = "Almost done";
    text = "Nothing left to pay. Only the answers are missing.";
  } else {
    title = "Nothing to pay yet"; // no bills
  }

  return (
    <>
      <h1 className="page-title mt-4">{title}</h1>
      {text && <p className="mt-2">{text}</p>}
    </>
  );
}

const payAddress = (path, { from, to }) => `${path}/pay?from=${from}&to=${to}`;

// A payment that I must send or get, on yellow.
function MyPayment({ payment, data, path, link }) {
  const { from, to, amount } = payment;
  const iPay = from === data.myMemberId;
  const name = nameOf(iPay ? to : from, data); // the other person
  const isOpen = data.group.status !== "closed" && mayRecord(payment, data);
  const buttonClass = "button w-auto max-w-full min-w-34 flex-auto rounded-[1.75rem] px-4 py-3 wrap-anywhere";

  return (
    <li className="mb-3 rounded-[18px] bg-sun p-5">
      <div className="flex items-center gap-3">
        <PayCircles from={from} to={to} data={data} />
        <p className="min-w-0 flex-1 text-lg leading-snug font-bold wrap-anywhere">
          {payText(payment, data)}
        </p>
      </div>
      <Amount amount={amount} size={3} width={22} />
      {isOpen && (
        // Next to each other, or below each other if they do not fit.
        <div className="mt-4 flex flex-wrap gap-3">
          {!iPay && link && (
            <a
              href={`https://wa.me/?text=${encodeURIComponent(
                buzzText(name, amount, data.group, `${window.location.origin}/join/${link.token}`),
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className={`${buttonClass} button-second`}
            >
              Buzz {name}
            </a>
          )}
          <Link
            href={payAddress(path, payment)}
            className={`${buttonClass} button-main`}
            // With many rows, "I got it" alone does not say which payment.
            aria-label={iPay ? undefined : `I got it: ${formatTaka(amount)} from ${name}`}
          >
            {iPay ? `I paid ${name}` : "I got it"}
          </Link>
        </div>
      )}
    </li>
  );
}

// A payment between two other people. Only the owner of the group can record it.
function OtherPayment({ payment, data, path }) {
  const isOpen = data.group.status !== "closed" && mayRecord(payment, data);
  return (
    <li className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 border-b border-line py-3">
      <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
        <PayCircles from={payment.from} to={payment.to} data={data} />
        <div className="min-w-0 flex-1">
          <p className="leading-snug font-bold wrap-anywhere">{payText(payment, data)}</p>
          <Amount amount={payment.amount} size={1.375} width={18} />
        </div>
      </div>
      {isOpen && (
        <Link
          href={payAddress(path, payment)}
          className="button button-second min-h-11 w-auto px-4"
          aria-label={`Record: ${payText(payment, data)}`}
        >
          Record
        </Link>
      )}
    </li>
  );
}

// `size` is in rem. Long amounts get smaller, so they always fit on one line. `width` says how
// much space there is on a small phone.
function Amount({ amount, size, width }) {
  const text = formatTaka(amount);
  return (
    <p
      className="font-display leading-tight font-extrabold"
      style={{ fontSize: `${Math.min(size, width / text.length)}rem` }}
    >
      {text}
    </p>
  );
}

// A payment that somebody recorded, and the receiver has not answered.
function WaitingPayment({ payment, data, onTakeBack }) {
  const what = `${paidWhomText(payment, data)} ${formatTaka(payment.amount)}`;
  return (
    <li className="py-3">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 flex-1 leading-snug font-bold wrap-anywhere">
          {paidWhomText(payment, data)}
        </p>
        <p className="shrink-0 font-display text-xl leading-snug font-bold">
          {formatTaka(payment.amount)}
        </p>
      </div>
      <p className="mt-1 text-sm">{howAndWhenText(payment)}</p>
      <p className="mt-1 text-sm wrap-anywhere">{waitingText(payment, data)}</p>
      {payment.canCancel && (
        <ConfirmDialog
          openText="Take it back"
          openLabel={`Take it back: ${what}`}
          openClass="text-link"
          title="Take it back?"
          text={`${what}. After this it does not count any more.`}
          confirmText="Take it back"
          onConfirm={onTakeBack}
        />
      )}
    </li>
  );
}
