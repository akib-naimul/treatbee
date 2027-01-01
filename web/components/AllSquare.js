import Link from "next/link";
import PersonCircle from "@/components/PersonCircle";
import { Bee } from "@/components/Logo";
import { formatTaka } from "@/lib/money";
import { summaryText } from "@/lib/payments";

const MAX_CIRCLES = 6; // with more people: the first 5 and "+7"

// The happy end of a group: nobody owes anything. It stands on yellow.
// `data` is the answer of GET /groups/:id, and `path` is the page of the group.
export default function AllSquare({ data, path }) {
  const { group, expenses, totalSpent, myMemberId } = data;
  const canClose = myMemberId === group.ownerMemberId && group.status !== "closed";
  // Rejected payments do not count. Without payments there were only treats, or bills for one person.
  const payments = data.payments.filter((payment) => payment.status !== "rejected").length;
  const summary = { name: group.name, spent: totalSpent, bills: expenses.length, payments };

  return (
    <div className="@container mt-6">
      <Bee className="h-20 w-25 motion-safe:animate-fly-in" />
      {/* 1cqw is 1% of the width of the box ("@container"), so it always fits on one line. */}
      <h1 className="mt-4 font-display text-[min(5.25rem,17.5cqw)] leading-none font-extrabold">
        All square.
      </h1>
      <p className="mt-3 text-lg font-bold">
        {payments > 0 && "Everyone has paid. "}Nobody owes anything.
      </p>

      {data.members.length > 1 && <People data={data} />}

      <dl className="mt-6">
        <Row name="Spent together" value={formatTaka(totalSpent)} />
        <Row name="Bills" value={expenses.length} />
        {payments > 0 && <Row name="Payments" value={payments} />}
      </dl>

      <a
        href={`https://wa.me/?text=${encodeURIComponent(summaryText(summary, window.location.origin))}`}
        target="_blank"
        rel="noopener noreferrer"
        className="button button-main mt-6"
      >
        Share the summary
      </a>
      {canClose && (
        // The settings page asks first, so nobody closes the group by mistake.
        <Link href={`${path}/settings`} className="button button-second mt-3">
          Close this group
        </Link>
      )}
    </div>
  );
}

function Row({ name, value }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-t-[1.5px] border-ink py-2">
      <dt className="font-bold">{name}</dt>
      <dd className="font-display text-2xl leading-tight font-bold">{value}</dd>
    </div>
  );
}

// The people as circles on one line.
function People({ data }) {
  const { members, myMemberId } = data;
  const shown = members.length > MAX_CIRCLES ? members.slice(0, MAX_CIRCLES - 1) : members;
  const more = members.length - shown.length;
  const names = shown.map((member) => member.name).join(", ");

  return (
    // The circles have only first letters, so a screen reader gets the names from the label.
    <div
      role="img"
      aria-label={more > 0 ? `${names} and ${more} more` : names}
      className="relative mt-6 flex justify-between"
    >
      <span className="absolute inset-x-0 top-1/2 border-t-[1.5px] border-ink" />
      {shown.map((member) => (
        <span key={member.id} className="relative">
          <PersonCircle name={member.name} isMe={member.id === myMemberId} joined={member.joined} />
        </span>
      ))}
      {more > 0 && (
        <span className="relative flex size-10 items-center justify-center rounded-full bg-ink text-sm font-bold text-ground">
          +{more}
        </span>
      )}
    </div>
  );
}
