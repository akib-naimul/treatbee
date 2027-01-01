"use client"; // this part runs in the browser

import Link from "next/link";
import { useState } from "react";
import { flushSync } from "react-dom";
import AnswerBox from "@/components/AnswerBox";
import BackLink from "@/components/BackLink";
import BalanceLists from "@/components/BalanceLists";
import BottomBar from "@/components/BottomBar";
import GroupNotFound from "@/components/GroupNotFound";
import LoadStatus from "@/components/LoadStatus";
import Message from "@/components/Message";
import MyBalance from "@/components/MyBalance";
import OpenAgain from "@/components/OpenAgain";
import { api } from "@/lib/api";
import { timeText } from "@/lib/dates";
import { paidText, shareText, treatText } from "@/lib/expenses";
import { formatTaka } from "@/lib/money";
import { questionWithAmount } from "@/lib/payments";
import { useFitsWindow } from "@/lib/useFitsWindow";
import { useLoad } from "@/lib/useLoad";

export default function Group({ groupId }) {
  const path = `/groups/${encodeURIComponent(groupId)}`;
  const { data, error, setData, tryAgain } = useLoad(path, { refresh: true });
  const [message, setMessage] = useState({ text: "" }); // what just happened

  if (error?.code === "GROUP_NOT_FOUND") return <GroupNotFound />;

  if (!data) {
    return (
      <div className="page-with-bar">
        <main className="page page-wide pt-6">
          <BackLink />
          <div className="mt-4">
            <LoadStatus error={error} tryAgain={tryAgain} />
          </div>
        </main>
        <BottomBar />
      </div>
    );
  }

  const { group, members } = data;
  const isClosed = group.status === "closed";
  const hasBills = data.expenses.length > 0;
  // Somebody can also owe money without a bill, for example after a paid bill was deleted.
  const hasNumbers = hasBills || data.balances.some((row) => row.amount !== 0);
  const canSettle = data.suggestedPayments.length > 0 || data.payments.length > 0;
  // Also when I am alone: then there is nobody to wait for, but somebody to invite.
  const canInvite = members.length === 1 || members.some((member) => !member.joined);

  // Below 1024px the plus of the bottom bar is always there. So the big "Add expense" is only for a
  // group without bills, and "Settle up" is the main button.
  const plusIsEnough = !isClosed && hasBills;
  const noButtonsOnPhone = plusIsEnough && !canSettle && !canInvite;

  // The button is gone when the group is open, so the message gets the focus.
  async function showOpened() {
    const newData = await api(path);
    flushSync(() => {
      setData(newData);
      setMessage({ text: "This group is open again." });
    });
  }

  // "Sadia paid, 25 Dec" or "Rafi paid, today · Rafi's treat"
  function billText(expense) {
    const treat = expense.splitType === "treat" ? ` · ${treatText(expense.payers, data)}` : "";
    return paidText(expense, data) + treat;
  }

  return (
    <div className="page-with-bar">
      {/* Without numbers there is too little for two columns. */}
      <main className={`page pt-6 ${hasNumbers ? "page-wide" : ""}`}>
        <div className="flex items-center justify-between gap-6">
          <BackLink />
          <Link href={`${path}/people`} className="text-link min-w-11 shrink-0 justify-end">
            People
          </Link>
        </div>
        <h1 className="page-title mt-4 wrap-anywhere">{group.name}</h1>
        {!isClosed && message.text && <Message message={message} />}

        <div className={hasNumbers ? "columns-laptop" : ""}>
          <LeftSide>
            {isClosed && (
              <div className="mt-4 rounded-[14px] border-[1.5px] border-ink px-5 py-4">
                <p className="font-bold">This group is closed. You can only read it.</p>
                {data.myMemberId === group.ownerMemberId && (
                  <OpenAgain path={path} onOpened={showOpened} />
                )}
              </div>
            )}
            <ToAnswer data={data} path={path} />
            {hasNumbers && (
              <>
                <MyBalance data={data} />
                <BalanceLists data={data} />
                <Link href={`${path}/numbers`} className="text-link mt-4">
                  All numbers
                </Link>
              </>
            )}

            {(!isClosed || canSettle) && (
              // The small buttons stand next to each other, or below each other if they do not fit.
              <div className={`mt-8 flex flex-wrap gap-3 ${noButtonsOnPhone ? "max-lg:hidden" : ""}`}>
                {!isClosed && (
                  <Link
                    href={`${path}/add`}
                    className={`button button-main ${plusIsEnough ? "max-lg:hidden" : ""}`}
                  >
                    Add expense
                  </Link>
                )}
                {canSettle && (
                  <Link
                    href={`${path}/settle`}
                    className={`button flex-1 basis-40 px-4 ${plusIsEnough ? "button-main-phone" : "button-second"}`}
                  >
                    Settle up
                  </Link>
                )}
                {!isClosed && canInvite && (
                  <Link href={`${path}/invite`} className="button button-second flex-1 basis-40 px-4">
                    Invite people
                  </Link>
                )}
              </div>
            )}
          </LeftSide>

          <div>
            <h2 className={`mt-8 font-display text-2xl font-bold ${hasNumbers ? "lg:mt-6" : ""}`}>
              What we spent
            </h2>
            {!hasBills ? (
              <p className="mt-2">{isClosed ? "No bills." : "No bills yet. Add the first one."}</p>
            ) : (
              <ul className="mt-2 divide-y divide-line">
                {data.expenses.map((expense) => (
                  <BillRow
                    key={expense.id}
                    href={`${path}/expenses/${expense.id}`}
                    expense={expense}
                    text={billText(expense)}
                    share={shareText(expense, data)}
                  />
                ))}
              </ul>
            )}

            {data.deletedExpenses.length > 0 && (
              <>
                <h2 className="mt-8 font-display text-2xl font-bold">Deleted bills</h2>
                <ul className="mt-2 divide-y divide-line">
                  {data.deletedExpenses.map((expense) => (
                    <BillRow
                      key={expense.id}
                      href={`${path}/expenses/${expense.id}`}
                      expense={expense}
                      text={`Deleted ${timeText(expense.deletedAt)}`}
                    />
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      </main>
      <BottomBar plusHref={isClosed ? null : `${path}/add`} />
    </div>
  );
}

// Payments that wait for my answer. One opens at once, more are in a list on "Settle up".
function ToAnswer({ data, path }) {
  const toAnswer = data.payments.filter((payment) => payment.canConfirm);
  if (toAnswer.length === 0) return null;
  const question = questionWithAmount(toAnswer[0], data);
  return (
    <div className="mt-6">
      {toAnswer.length === 1 ? (
        <AnswerBox
          text={question}
          href={`${path}/payments/${toAnswer[0].id}`}
          linkText="Answer"
          label={`Answer: ${question}`}
        />
      ) : (
        <AnswerBox
          text={`${toAnswer.length} payments wait for your answer`}
          href={`${path}/settle`}
          linkText="Go to Settle up"
        />
      )}
    </div>
  );
}

// The left side on a laptop. It stays on the screen while I scroll the bills, if it fits.
function LeftSide({ children }) {
  const [box, fits] = useFitsWindow();
  return (
    <div ref={box} className={fits ? "lg:sticky lg:top-6" : ""}>
      {children}
    </div>
  );
}

// One bill in a list. The whole row is a link to its page.
function BillRow({ href, expense, text, share }) {
  return (
    <li>
      <Link href={href} className="row-link flex items-start justify-between gap-3 py-3">
        <div className="min-w-0 flex-1">
          <p className="row-title leading-snug font-bold wrap-anywhere">{expense.title}</p>
          <p className="mt-1 text-sm wrap-anywhere">{text}</p>
        </div>
        <div className="max-w-1/2 shrink-0 text-right">
          <p className="font-display text-xl leading-snug font-bold">{formatTaka(expense.amount)}</p>
          {share && <p className="mt-1 text-sm">{share}</p>}
        </div>
      </Link>
    </li>
  );
}
