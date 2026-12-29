"use client"; // this part runs in the browser

import Link from "next/link";
import BackLink from "@/components/BackLink";
import BalanceLists from "@/components/BalanceLists";
import GroupNotFound from "@/components/GroupNotFound";
import LoadStatus from "@/components/LoadStatus";
import MyBalance from "@/components/MyBalance";
import { timeText } from "@/lib/dates";
import { paidText, shareText, treatText } from "@/lib/expenses";
import { formatTaka } from "@/lib/money";
import { useLoad } from "@/lib/useLoad";

export default function Group({ groupId }) {
  const path = `/groups/${encodeURIComponent(groupId)}`;
  const { data, error, tryAgain } = useLoad(path, { refresh: true });

  if (error?.code === "GROUP_NOT_FOUND") return <GroupNotFound />;

  if (!data) {
    return (
      <main className="page pt-6">
        <BackLink />
        <div className="mt-4">
          <LoadStatus error={error} tryAgain={tryAgain} />
        </div>
      </main>
    );
  }

  const { group, members } = data;
  const isClosed = group.status === "closed";
  const hasBills = data.expenses.length > 0;
  const someoneIsMissing = members.some((member) => !member.joined);

  // "Sadia paid, 25 Dec" or "Rafi paid, today · Rafi's treat"
  function billText(expense) {
    const treat = expense.splitType === "treat" ? ` · ${treatText(expense.payers, data)}` : "";
    return paidText(expense, data) + treat;
  }

  return (
    <main className="page pt-6">
      <div className="flex items-center justify-between gap-6">
        <BackLink />
        <Link href={`${path}/people`} className="text-link min-w-11 shrink-0 justify-end">
          People
        </Link>
      </div>
      <h1 className="page-title mt-4 wrap-anywhere">{group.name}</h1>

      {hasBills && (
        <>
          <MyBalance data={data} />
          <BalanceLists data={data} />
        </>
      )}

      {!isClosed && (
        <div className="mt-8 space-y-3">
          <Link href={`${path}/add`} className="button button-main">
            Add expense
          </Link>
          {someoneIsMissing && (
            <Link href={`${path}/invite`} className="button button-second">
              Invite people
            </Link>
          )}
        </div>
      )}

      <h2 className="mt-8 font-display text-2xl font-bold">What we spent</h2>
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
    </main>
  );
}

// One bill in a list. The whole row is a link to its page.
function BillRow({ href, expense, text, share }) {
  return (
    <li>
      <Link href={href} className="flex items-start justify-between gap-3 py-3">
        <div className="min-w-0 flex-1">
          <p className="leading-snug font-bold wrap-anywhere">{expense.title}</p>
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
