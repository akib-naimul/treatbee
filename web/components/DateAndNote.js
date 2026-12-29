import FieldProblem from "@/components/FieldProblem";

// "When?" and "Note", the last two fields of a bill and of a payment.
export default function DateAndNote({ date, onDate, problem, note, onNote }) {
  return (
    <>
      <label htmlFor="date" className="mt-8 block font-bold">
        When?
      </label>
      <input
        id="date"
        type="date"
        className="input mt-2 min-w-0 appearance-none"
        value={date}
        onChange={(event) => onDate(event.target.value)}
        max="9999-12-31"
        aria-describedby={problem ? "date-problem" : undefined}
      />
      <FieldProblem id="date" text={problem} />

      <label htmlFor="note" className="mt-8 block font-bold">
        Note (optional)
      </label>
      <textarea
        id="note"
        className="input mt-2 h-24 py-3"
        value={note}
        onChange={(event) => onNote(event.target.value)}
        maxLength={200}
      />
    </>
  );
}
