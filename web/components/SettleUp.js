"use client"; // this part runs in the browser

import Link from "next/link";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import AllSquare from "@/components/AllSquare";
import AnswerBox from "@/components/AnswerBox";
import BackLink from "@/components/BackLink";
import ConfirmDialog from "@/components/ConfirmDialog";
import GroupNotFound from "@/components/GroupNotFound";
import LoadStatus from "@/components/LoadStatus";
import Message from "@/components/Message";
import PayCircles from "@/components/PayCircles";
import ShowAllButton from "@/components/ShowAllButton";
import { api } from "@/lib/api";
import { nameOf } from "@/lib/expenses";
import { formatTaka } from "@/lib/money";
import { mayRecord } from "@/lib/paymentForm";
import {
  buzzText,
  findNotArrived,
  howAndWhenText,
  paidWhomText,
  payText,
  questionWithAmount,
  waitingText,
} from "@/lib/payments";
import { getSavedMessage, setSavedMessage } from "@/lib/savedMessage";
import { useInviteLink, useLoad } from "@/lib/useLoad";

const FIRST_ROWS = 5; // a longer list of past payments has a button to show the rest

export default function SettleUp({ groupId }) {
  const path = `/groups/${encodeURIComponent(groupId)}`;
  const { data, error, setData, tryAgain } = useLoad(path, { refresh: true });
  // Only for "Buzz". If it fails, the page works without that button.
  const linkLoad = useInviteLink(path, data?.group.version);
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
  const paymentPage = (payment) => `${path}/payments/${payment.id}`;

  // Every payment is in one of these three: I must answer, somebody else must answer, or it is done.
  const toAnswer = data.payments.filter((payment) => payment.canConfirm);
  const waiting = data.payments.filter(({ status, canConfirm }) => status === "pending" && !canConfirm);
  const past = data.payments.filter((payment) => payment.status !== "pending");
  const notArrived = isClosed ? [] : findNotArrived(data);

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
    <main>
      {/* The top of the page. It is yellow from side to side when everything is paid. */}
      <div className={data.isAllSquare ? "bg-sun pb-10" : ""}>
        <div className="page-width pt-6">
          {/* "flex" lets a long group name get shorter, so it never makes the page wider. */}
          <div className="flex">
            <BackLink href={path} text={group.name} />
          </div>
          {message.text && <Message message={message} />}
          {data.isAllSquare ? (
            <AllSquare data={data} />
          ) : (
            <Title data={data} isWaiting={toAnswer.length + waiting.length > 0} />
          )}
        </div>
      </div>

      <div className="page pt-0">
        {toAnswer.length > 0 && (
          <ul role="list" className="mt-6 space-y-3">
            {toAnswer.map((payment) => (
              <li key={payment.id}>
                <AnswerBox
                  text={questionWithAmount(payment, data)}
                  href={paymentPage(payment)}
                  linkText="Answer"
                  label={`Answer: ${questionWithAmount(payment, data)}`}
                />
              </li>
            ))}
          </ul>
        )}

        {notArrived.map((payment) => (
          <NotArrived key={payment.id} payment={payment} data={data} href={paymentPage(payment)} />
        ))}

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
                <PaymentRow
                  key={payment.id}
                  payment={payment}
                  data={data}
                  href={paymentPage(payment)}
                  status={waitingText(payment, data)}
                >
                  {payment.canCancel && (
                    <TakeBack payment={payment} data={data} onTakeBack={() => takeBack(payment)} />
                  )}
                </PaymentRow>
              ))}
            </ul>
          </>
        )}

        {!isClosed && members.length > 1 && (
          <Link href={`${path}/pay`} className="text-link mt-6">
            Record another payment
          </Link>
        )}
        {!isClosed && !data.isAllSquare && (
          <p className="mt-4">Pay in cash, bKash, Nagad, card or bank. Then record it here.</p>
        )}

        {past.length > 0 && <PastPayments payments={past} data={data} paymentPage={paymentPage} />}
      </div>
    </main>
  );
}

// The title says how far we are, and the text below it says a bit more. Not for "All square".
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

// I sent this payment, and the other person says it did not arrive.
function NotArrived({ payment, data, href }) {
  const text = `${nameOf(payment.to, data)} says the ${formatTaka(payment.amount)} did not arrive.`;
  return (
    <div className="mt-6 rounded-[18px] border-[1.5px] border-ink px-5 pt-4 pb-2">
      <p className="text-lg leading-snug font-bold wrap-anywhere">{text}</p>
      <Link href={href} className="text-link" aria-label={`See this payment: ${text}`}>
        See this payment
      </Link>
    </div>
  );
}

// One payment in a list. The whole row is a link to its page. `children` stands below the link,
// so a button there works on its own.
function PaymentRow({ payment, data, href, status, children }) {
  return (
    <li>
      <Link href={href} className="row-link block py-3">
        <div className="flex items-start justify-between gap-3">
          <p className="row-title min-w-0 flex-1 leading-snug font-bold wrap-anywhere">
            {paidWhomText(payment, data)}
          </p>
          <p className="shrink-0 font-display text-xl leading-snug font-bold">
            {formatTaka(payment.amount)}
          </p>
        </div>
        <p className="mt-1 text-sm">{howAndWhenText(payment)}</p>
        <p className="mt-1 text-sm wrap-anywhere">{status}</p>
      </Link>
      {children}
    </li>
  );
}

function TakeBack({ payment, data, onTakeBack }) {
  const what = `${paidWhomText(payment, data)} ${formatTaka(payment.amount)}`;
  return (
    <ConfirmDialog
      openText="Take it back"
      openLabel={`Take it back: ${what}`}
      openClass="text-link mb-2"
      title="Take it back?"
      text={`${what}. After this it does not count any more.`}
      confirmText="Take it back"
      onConfirm={onTakeBack}
    />
  );
}

// Confirmed and rejected payments, the newest first. That is the order of the server.
function PastPayments({ payments, data, paymentPage }) {
  const [showAll, setShowAll] = useState(false);
  const isLong = payments.length > FIRST_ROWS;

  return (
    <>
      <h2 className="mt-8 font-display text-2xl font-bold">Past payments</h2>
      <ul role="list" className="mt-2 divide-y divide-line">
        {(showAll ? payments : payments.slice(0, FIRST_ROWS)).map((payment) => (
          <PaymentRow
            key={payment.id}
            payment={payment}
            data={data}
            href={paymentPage(payment)}
            status={payment.status === "confirmed" ? "Confirmed" : `${nameOf(payment.to, data)} said no`}
          />
        ))}
      </ul>
      {isLong && <ShowAllButton count={payments.length} showAll={showAll} onChange={setShowAll} />}
    </>
  );
}
