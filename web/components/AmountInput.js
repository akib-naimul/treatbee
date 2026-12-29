import FieldProblem from "@/components/FieldProblem";
import { TAKA_SIGN } from "@/lib/money";

// The very big input for the amount of a bill or a payment. `value` is the typed text.
export default function AmountInput({ label, value, onChange, problem, autoFocus }) {
  // Long amounts get smaller, so they always fit on the line.
  const size = `${Math.min(3.5, 21 / Math.max(value.length, 1))}rem`;

  return (
    <>
      <label htmlFor="amount" className="font-bold">
        {label}
      </label>
      {/* The line gets thicker when the input has the focus. */}
      <div className="flex h-18 items-center gap-2 border-b-[1.5px] border-ink font-display font-extrabold focus-within:shadow-[0_2px_0_var(--color-ink)]">
        <span aria-hidden="true" className="text-[3.5rem] leading-none">
          {TAKA_SIGN}
        </span>
        <input
          id="amount"
          className="h-full w-full min-w-0 bg-ground outline-none"
          style={{ fontSize: size }}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          inputMode="decimal"
          maxLength={16}
          autoComplete="off"
          aria-describedby={problem ? "amount-problem" : undefined}
          autoFocus={autoFocus}
        />
      </div>
      <FieldProblem id="amount" text={problem} />
    </>
  );
}
