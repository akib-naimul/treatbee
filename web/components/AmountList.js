// One amount input for each person. Used for "More than one" payer and for an exact split.
// `field` makes the ids different, because both lists can be on the page together.
export default function AmountList({ field, people, texts, onChange, hasProblem }) {
  return (
    <ul className="mt-2">
      {people.map(({ id, label }) => (
        <li key={id} className="flex items-center justify-between gap-3 py-1.5">
          <label htmlFor={`${field}-${id}`} className="min-w-0 flex-1 font-bold wrap-anywhere">
            {label}
          </label>
          <input
            id={`${field}-${id}`}
            className="input w-36 shrink-0 text-right"
            value={texts[id] || ""}
            onChange={(event) => onChange({ ...texts, [id]: event.target.value })}
            inputMode="decimal"
            maxLength={16}
            autoComplete="off"
            aria-describedby={hasProblem ? `${field}-problem` : undefined}
          />
        </li>
      ))}
    </ul>
  );
}
