"use client"; // this part runs in the browser

import Link from "next/link";
import BackLink from "@/components/BackLink";
import GroupNotFound from "@/components/GroupNotFound";
import LoadStatus from "@/components/LoadStatus";
import NumbersTable from "@/components/NumbersTable";
import PaymentList from "@/components/PaymentList";
import { formatTaka } from "@/lib/money";
import { countNumbers, doesCount, rowInWords } from "@/lib/numbers";
import { payText } from "@/lib/payments";
import { useLoad } from "@/lib/useLoad";

// Where every balance comes from: who spent what, whose share it was, and who paid whom.
export default function AllNumbers({ groupId }) {
  const path = `/groups/${encodeURIComponent(groupId)}`;
  const { data, error, tryAgain } = useLoad(path, { refresh: true });

  if (error?.code === "GROUP_NOT_FOUND") return <GroupNotFound />;

  if (!data) {
    return (
      <main className="page page-wide pt-6">
        <BackLink href={path} text="Back to the group" />
        <div className="mt-4">
          <LoadStatus error={error} tryAgain={tryAgain} />
        </div>
      </main>
    );
  }

  const rows = countNumbers(data); // I am the first one
  const payments = data.payments.filter(doesCount);
  const hasBills = data.expenses.length > 0;
  const hasNumbers = hasBills || payments.length > 0;
  const isWaiting = payments.some((payment) => payment.status === "pending");

  return (
    // Without numbers there is too little for two columns.
    <main className={`page pt-6 ${hasNumbers ? "page-wide" : ""}`}>
      {/* "flex" lets a long group name get shorter, so it never makes the page wider. */}
      <div className="flex">
        <BackLink href={path} text={data.group.name} />
      </div>
      <h1 className="page-title mt-4">All numbers</h1>
      {hasNumbers && <p className="mt-2">All amounts are in taka.</p>}

      <div className={hasNumbers ? "columns-laptop" : ""}>
        <div>
          <p className="mt-6 text-lg leading-snug font-bold">{rowInWords(rows[0], hasBills)}</p>
          {hasNumbers && (
            <>
              <NumbersTable rows={rows} data={data} />
              <p className="mt-4">Spent minus share plus settled = now.</p>
              {isWaiting && <p className="mt-2">Payments that wait for an answer count too.</p>}
            </>
          )}
        </div>

        <div>
          {payments.length > 0 && (
            <>
              <h2 className="mt-8 font-display text-2xl font-bold lg:mt-6">Payments</h2>
              <PaymentList payments={payments} data={data} path={path} />
            </>
          )}
          <h2
            className={`mt-8 font-display text-2xl font-bold ${payments.length === 0 ? "lg:mt-6" : ""}`}
          >
            Still to pay
          </h2>
          <StillToPay data={data} path={path} />
        </div>
      </div>
    </main>
  );
}

// The suggested payments, only to read. The buttons for them are on "Settle up".
function StillToPay({ data, path }) {
  if (data.suggestedPayments.length === 0) return <p className="mt-2">Nothing left to pay.</p>;

  return (
    <>
      {/* Safari forgets that this is a list when it has no dots, so we say it with role. */}
      <ul role="list" className="mt-2 divide-y divide-line">
        {data.suggestedPayments.map((payment) => (
          <li key={payment.from + payment.to} className="flex items-start justify-between gap-3 py-3">
            <p className="min-w-0 flex-1 leading-snug font-bold wrap-anywhere">
              {payText(payment, data)}
            </p>
            <p className="shrink-0 font-display text-xl leading-snug font-bold">
              {formatTaka(payment.amount)}
            </p>
          </li>
        ))}
      </ul>
      <Link href={`${path}/settle`} className="button button-second mt-6">
        Settle up
      </Link>
    </>
  );
}
