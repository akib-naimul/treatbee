import { formatTaka } from "@/lib/money";
import { useCountTo } from "@/lib/useCountTo";

// My balance, very big, and what the group spent. `data` is the answer of GET /groups/:id.
export default function MyBalance({ data }) {
  const { balances, myMemberId, totalSpent } = data;
  const mine = balances.find((row) => row.memberId === myMemberId).amount;
  const isAllSquare = balances.every((row) => row.amount === 0);
  const spent = useCountTo(totalSpent);

  return (
    // On a small screen, or with long amounts, "Group spent" goes below.
    <div className="mt-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      {mine !== 0 && <BigBalance amount={mine} />}
      {mine === 0 && !isAllSquare && (
        <p className="font-display text-[2.5rem] leading-tight font-extrabold">You are square</p>
      )}
      {isAllSquare && (
        <div>
          <p className="font-display text-[2.5rem] leading-tight font-extrabold">All square</p>
          <p>Nobody owes anything</p>
        </div>
      )}
      <div>
        <p className="text-sm">Group spent</p>
        <p className="font-display text-2xl leading-tight font-bold">{formatTaka(spent)}</p>
      </div>
    </div>
  );
}

function BigBalance({ amount }) {
  // It can count from "get" through 0 to "owe", so the words must fit the number on the screen.
  const shown = useCountTo(amount);
  const iGet = (shown || amount) > 0;
  const text = formatTaka(Math.abs(shown));
  // Long amounts get smaller, so they always fit on one line.
  const size = `${Math.min(3.5, 26 / text.length)}rem`;

  return (
    <div className={iGet ? "text-get" : "text-owe"}>
      <p className="font-bold">{iGet ? "You get back" : "You owe"}</p>
      <p className="font-display leading-none font-extrabold" style={{ fontSize: size }}>
        {text}
      </p>
    </div>
  );
}
