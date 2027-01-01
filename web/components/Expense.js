"use client"; // this part runs in the browser

import Link from "next/link";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import BackLink from "@/components/BackLink";
import ConfirmDialog from "@/components/ConfirmDialog";
import ExpenseNotFound from "@/components/ExpenseNotFound";
import GroupNotFound from "@/components/GroupNotFound";
import LoadStatus from "@/components/LoadStatus";
import PersonRow from "@/components/PersonRow";
import { api } from "@/lib/api";
import { timeText } from "@/lib/dates";
import {
  askText,
  findPerson,
  frozenText,
  nameOf,
  paidText,
  peopleOfBill,
  treatText,
} from "@/lib/expenses";
import { historyTexts } from "@/lib/history";
import { formatTaka } from "@/lib/money";
import { useLoad } from "@/lib/useLoad";

export default function Expense({ groupId, expenseId }) {
  const groupPath = `/groups/${encodeURIComponent(groupId)}`;
  // The page of the bill and its address in the API are the same.
  const path = `${groupPath}/expenses/${encodeURIComponent(expenseId)}`;
  const { data, error, setData, tryAgain } = useLoad(path, { refresh: true });
  const title = useRef(null);

  if (error?.code === "GROUP_NOT_FOUND") return <GroupNotFound />;
  if (error?.code === "EXPENSE_NOT_FOUND") return <ExpenseNotFound path={groupPath} />;

  if (!data) {
    return (
      <main className="page page-wide pt-6">
        <BackLink href={groupPath} text="Back to the group" />
        <div className="mt-4">
          <LoadStatus error={error} tryAgain={tryAgain} />
        </div>
      </main>
    );
  }

  const { group, expense, history } = data;
  const { payers, splits, splitType } = expense;

  // Delete or restore, and then load the bill again with its new history.
  async function send(method, address) {
    await api(address, { method });
    const newData = await api(path);
    // The button I tapped goes away. flushSync shows the new page at once, so after it we
    // can move the focus to the title.
    flushSync(() => setData(newData));
    title.current?.focus();
  }

  const frozen = frozenText(peopleOfBill(expense), "bill", data);
  const amount = formatTaka(expense.amount);
  // Long amounts get smaller, so they always fit on one line.
  const amountSize = `${Math.min(4, 26 / amount.length)}rem`;

  return (
    <main className="page page-wide pt-6">
      <div className="flex items-center justify-between gap-6">
        <BackLink href={groupPath} text={group.name} />
        {expense.canEdit && (
          <Link href={`${path}/edit`} className="text-link min-w-11 shrink-0 justify-end">
            Edit
          </Link>
        )}
      </div>

      {/* On a laptop the buttons are below the first part. They come last here, so the keyboard
          and screen readers get everything in the same order as on a phone. */}
      <div className="columns-laptop lg:grid-rows-[auto_1fr]">
        <div>
          <div role="status">
            {expense.deletedAt && <p className="mt-4 font-bold">This bill is deleted.</p>}
            {frozen && <p className="mt-4 font-bold wrap-anywhere">{frozen}</p>}
          </div>
          {expense.canRestore && <RestoreButton onRestore={() => send("POST", `${path}/restore`)} />}

          <h1 ref={title} tabIndex={-1} className="page-title mt-4 text-[2rem] wrap-anywhere">
            {expense.title}
          </h1>
          <p className="font-display leading-tight font-extrabold" style={{ fontSize: amountSize }}>
            {amount}
          </p>
          <p className="mt-1 wrap-anywhere">{paidText(expense, data)}</p>
          {expense.note && <p className="mt-3 whitespace-pre-line wrap-anywhere">{expense.note}</p>}

          {payers.length > 1 && (
            <>
              <h2 className="mt-8 font-display text-2xl font-bold">Who paid</h2>
              <ul className="mt-2">
                {payers.map((payer) => (
                  <MoneyRow key={payer.memberId} row={payer} data={data} />
                ))}
              </ul>
            </>
          )}
        </div>

        <div className="lg:row-span-2">
          <h2 className="mt-8 font-display text-2xl font-bold lg:mt-4">Shares</h2>
          {splitType === "treat" ? (
            <p className="mt-2 wrap-anywhere">{treatText(payers, data)}. Nobody owes anything.</p>
          ) : (
            <ul className="mt-2">
              {splits.map((split) => (
                <MoneyRow
                  key={split.memberId}
                  row={split}
                  data={data}
                  text={splitType === "shares" && `${split.weight} ${split.weight === 1 ? "share" : "shares"}`}
                />
              ))}
            </ul>
          )}

          <h2 className="mt-8 font-display text-2xl font-bold">What happened here</h2>
          <ul className="mt-2 divide-y divide-line">
            {history.map((line) => (
              <li key={line.id} className="py-3 wrap-anywhere">
                {historyTexts(line, data).map((text) => (
                  <p key={text}>{text}</p>
                ))}
                <p className="mt-1 text-sm">{timeText(line.createdAt)}</p>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-8 space-y-3">
          <AskButton data={data} />
          {expense.canEdit && (
            <ConfirmDialog
              openText="Delete"
              openClass="button button-second"
              title={`Delete "${expense.title}"?`}
              text="The bill goes to Deleted bills. You can restore it for 30 days."
              confirmText="Delete"
              onConfirm={() => send("DELETE", path)}
            />
          )}
        </div>
      </div>
    </main>
  );
}

// One person with an amount. `row` is { memberId, amount }.
function MoneyRow({ row, data, text }) {
  const person = findPerson(row.memberId, data);
  const name = nameOf(row.memberId, data);
  return (
    <PersonRow
      name={person?.name || name}
      title={name}
      text={text}
      isMe={row.memberId === data.myMemberId}
      joined={person?.joined}
    >
      <p className="shrink-0 font-display text-xl font-bold">{formatTaka(row.amount)}</p>
    </PersonRow>
  );
}

// Opens WhatsApp with a ready message to the person who added this bill.
function AskButton({ data }) {
  const { group, members, myMemberId, expense } = data;
  const person = members.find(({ id }) => id === expense.createdBy);
  if (!person || person.id === myMemberId) return null;

  const message = askText(person.name, expense, group);
  return (
    <a
      href={`https://wa.me/?text=${encodeURIComponent(message)}`}
      target="_blank"
      rel="noopener noreferrer"
      className="button button-second py-3 wrap-anywhere"
    >
      Ask {person.name} about this
    </a>
  );
}

function RestoreButton({ onRestore }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false); // changes at once, so a double tap cannot send twice

  async function restore() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      await onRestore();
    } catch (problem) {
      setError(problem.message);
    }
    setBusy(false);
    sending.current = false;
  }

  return (
    <>
      <button type="button" className="button button-main mt-3" onClick={restore}>
        {busy ? "One moment..." : "Restore"}
      </button>
      {error && (
        <p role="alert" className="mt-3 font-bold text-owe wrap-anywhere">
          {error}
        </p>
      )}
    </>
  );
}
