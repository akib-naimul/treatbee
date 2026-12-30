import Link from "next/link";
import { useState } from "react";
import ShowAllButton from "@/components/ShowAllButton";
import { nameOf } from "@/lib/expenses";
import { formatTaka } from "@/lib/money";
import { howAndWhenText, paidWhomText, waitingText } from "@/lib/payments";

const FIRST_ROWS = 5; // a longer list has a button to show the rest

// A list of payments, the newest first. That is the order of the server.
// `path` is the path of the group.
export default function PaymentList({ payments, data, path }) {
  const [showAll, setShowAll] = useState(false);
  const isLong = payments.length > FIRST_ROWS;

  return (
    <>
      {/* Safari forgets that this is a list when it has no dots, so we say it with role. */}
      <ul role="list" className="mt-2 divide-y divide-line">
        {(showAll ? payments : payments.slice(0, FIRST_ROWS)).map((payment) => (
          <PaymentRow key={payment.id} payment={payment} data={data} path={path} />
        ))}
      </ul>
      {isLong && <ShowAllButton count={payments.length} showAll={showAll} onChange={setShowAll} />}
    </>
  );
}

// One payment. The whole row is a link to its page. `children` stands below the link,
// so a button there works on its own.
export function PaymentRow({ payment, data, path, children }) {
  return (
    <li>
      <Link href={`${path}/payments/${payment.id}`} className="row-link block py-3">
        <div className="flex items-start justify-between gap-3">
          <p className="row-title min-w-0 flex-1 leading-snug font-bold wrap-anywhere">
            {paidWhomText(payment, data)}
          </p>
          <p className="shrink-0 font-display text-xl leading-snug font-bold">
            {formatTaka(payment.amount)}
          </p>
        </div>
        <p className="mt-1 text-sm">{howAndWhenText(payment)}</p>
        <p className="mt-1 text-sm wrap-anywhere">{statusOf(payment, data)}</p>
      </Link>
      {children}
    </li>
  );
}

function statusOf(payment, data) {
  if (payment.status === "pending") return waitingText(payment, data);
  if (payment.status === "confirmed") return "Confirmed";
  return `${nameOf(payment.to, data)} said no`;
}
