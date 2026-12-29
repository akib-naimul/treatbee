import AmountList from "@/components/AmountList";
import FieldProblem from "@/components/FieldProblem";
import PillRadio from "@/components/PillRadio";
import { MAX_WEIGHT, totalText } from "@/lib/expenseForm";
import { formatTaka } from "@/lib/money";

const TYPES = [
  ["equal", "Equal"],
  ["shares", "Shares"],
  ["exact", "Exact"],
];

// "Split": who shares the bill, and how. `people` is [{ id, label }] in the order of the group.
// `change` saves a part of the form, for example change({ splitType: "shares" }).
export default function SplitPicker({ form, bill, people, change, problem }) {
  const { splitType, leftOut, weights } = form;
  const problemId = splitType === "exact" ? "exact" : "split";
  const describedBy = problem ? `${problemId}-problem` : undefined;

  function shareOf(id) {
    const share = bill.shares.find((row) => row.memberId === id);
    return share ? formatTaka(share.amount) : "";
  }

  const count = bill.people.length;

  return (
    <fieldset className="mt-8 min-w-0">
      <legend className="font-bold">Split</legend>
      {/* Three buttons that touch each other. Only the ends are round. */}
      <div className="mt-2 flex">
        {TYPES.map(([type, label]) => (
          <PillRadio
            key={type}
            name="split-type"
            label={label}
            checked={splitType === type}
            onPick={() => change({ splitType: type })}
            className="flex-1 px-2 not-first:-ml-[1.5px] first:rounded-l-full last:rounded-r-full"
          />
        ))}
      </div>
      <FieldProblem id={problemId} text={problem} />

      {splitType === "equal" && (
        <ul className="mt-2">
          {people.map(({ id, label }) => (
            <li key={id}>
              <label className="flex min-h-13 cursor-pointer items-center gap-3 py-1">
                <input
                  id={`split-${id}`}
                  type="checkbox"
                  className="checkbox"
                  checked={!leftOut.includes(id)}
                  onChange={(event) =>
                    change({
                      leftOut: event.target.checked
                        ? leftOut.filter((other) => other !== id)
                        : [...leftOut, id],
                    })
                  }
                  aria-describedby={describedBy}
                />
                <span className="min-w-0 flex-1 font-bold wrap-anywhere">{label}</span>
                <span className="shrink-0">{shareOf(id)}</span>
              </label>
            </li>
          ))}
        </ul>
      )}

      {splitType === "shares" && (
        <ul className="mt-2">
          {people.map(({ id, label }) => (
            <WeightRow
              key={id}
              id={id}
              label={label}
              weight={weights[id] ?? 1}
              share={shareOf(id)}
              onChange={(weight) => change({ weights: { ...weights, [id]: weight } })}
              describedBy={describedBy}
            />
          ))}
        </ul>
      )}

      {splitType === "exact" && (
        <AmountList
          field="exact"
          people={people}
          texts={form.exact}
          onChange={(exact) => change({ exact })}
          hasProblem={Boolean(problem)}
        />
      )}

      <div role="status" className="mt-2">
        {splitType === "exact" && bill.hasTotal && !bill.exact.wrongId && (
          <p className="font-bold">{totalText(bill.exact.rows, bill.total)}</p>
        )}
        <p>
          {count === 0 && "Nobody is in this bill yet"}
          {count > 0 && `Split between ${count === 1 ? "1 person" : `${count} people`}`}
        </p>
      </div>
    </fieldset>
  );
}

// One person with minus and plus. 0 shares means: not in this bill.
function WeightRow({ id, label, weight, share, onChange, describedBy }) {
  const buttonClass =
    "flex size-11 cursor-pointer items-center justify-center rounded-full border-[1.5px] border-ink text-2xl leading-none font-bold";

  // On a very small phone, or with a very big amount, the share goes to the line below.
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
      <span className="min-w-20 flex-1 font-bold wrap-anywhere">{label}</span>
      <span className="flex items-center gap-1">
        <button
          type="button"
          className={buttonClass}
          aria-label={`One share less for ${label}`}
          onClick={() => onChange(Math.max(0, weight - 1))}
        >
          <span aria-hidden="true">−</span>
        </button>
        <span role="status" className="w-10 text-center font-bold">
          {weight}
        </span>
        <button
          id={`split-${id}`}
          type="button"
          className={buttonClass}
          aria-label={`One share more for ${label}`}
          aria-describedby={describedBy}
          onClick={() => onChange(Math.min(MAX_WEIGHT, weight + 1))}
        >
          <span aria-hidden="true">+</span>
        </button>
      </span>
      <span className="ml-auto min-w-16 text-right">{share}</span>
    </li>
  );
}
