import { useRef, useState } from "react";
import AmountList from "@/components/AmountList";
import FieldProblem from "@/components/FieldProblem";
import PillRadio from "@/components/PillRadio";
import SplitPicker from "@/components/SplitPicker";
import { MANY, findProblems, readForm, totalText } from "@/lib/expenseForm";
import { nameOf, treatText } from "@/lib/expenses";
import { TAKA_SIGN } from "@/lib/money";

// The form of a bill, for adding and for editing.
// `data` has the members and which one is me. `splitSeed` decides who gets the extra taka.
// `firstForm` is what is filled in at the start, and `onChange` gets the form after each change.
// `onSave` sends the bill and opens the next page. If it fails, the error shows above "Save".
export default function ExpenseForm({ data, splitSeed, firstForm, onChange, onSave }) {
  const [form, setForm] = useState(firstForm);
  const [tried, setTried] = useState(false); // after the first "Save" we show what is missing
  const [saveError, setSaveError] = useState("");
  const [busy, setBusy] = useState(false);
  const sending = useRef(false); // changes at once, so a double tap cannot send twice

  const { members, myMemberId } = data;
  const bill = readForm(form, data, splitSeed);
  const problems = findProblems(form, bill, data);
  const problemOf = (field) => (tried && problems.find((one) => one.field === field)?.text) || "";

  const people = members.map(({ id }) => ({ id, label: nameOf(id, data) }));
  const isMe = ({ id }) => id === myMemberId;
  const meFirst = [...people.filter(isMe), ...people.filter((person) => !isMe(person))];

  function change(newValues) {
    if (sending.current) return; // the bill is on its way, so it must not change now
    const newForm = { ...form, ...newValues };
    setForm(newForm);
    onChange?.(newForm);
  }

  async function save(event) {
    event.preventDefault(); // do not reload the page
    if (sending.current) return;
    setTried(true);
    if (problems.length > 0) {
      document.getElementById(problems[0].focusId).focus(); // go to the first problem
      return;
    }

    sending.current = true;
    setBusy(true);
    setSaveError("");
    try {
      await onSave({
        title: form.title,
        date: form.date,
        note: form.note,
        amount: bill.total,
        payers: bill.payers,
        splitType: form.isTreat ? "treat" : form.splitType,
        people: bill.people,
      });
      // It worked. The button stays off until the next page opens.
    } catch (problem) {
      setSaveError(problem.message);
      setBusy(false);
      sending.current = false;
    }
  }

  // Long amounts get smaller, so they always fit on the line.
  const amountSize = `${Math.min(3.5, 21 / Math.max(form.amount.length, 1))}rem`;

  return (
    // noValidate: we show our own messages, not the ones of the browser.
    <form onSubmit={save} noValidate className="columns-laptop">
      <div>
        <label htmlFor="amount" className="font-bold">
          How much?
        </label>
        {/* The line gets thicker when the input has the focus. */}
        <div className="flex h-18 items-center gap-2 border-b-[1.5px] border-ink font-display font-extrabold focus-within:shadow-[0_2px_0_var(--color-ink)]">
          <span aria-hidden="true" className="text-[3.5rem] leading-none">
            {TAKA_SIGN}
          </span>
          <input
            id="amount"
            className="h-full w-full min-w-0 bg-ground outline-none"
            style={{ fontSize: amountSize }}
            value={form.amount}
            onChange={(event) => change({ amount: event.target.value })}
            inputMode="decimal"
            maxLength={16}
            autoComplete="off"
            aria-describedby={problemOf("amount") ? "amount-problem" : undefined}
            autoFocus
          />
        </div>
        <FieldProblem id="amount" text={problemOf("amount")} />

        <label htmlFor="title" className="mt-8 block font-bold">
          What for?
        </label>
        <input
          id="title"
          className="input mt-2"
          value={form.title}
          onChange={(event) => change({ title: event.target.value })}
          placeholder="Like: Seafood dinner"
          maxLength={60}
          autoComplete="off"
          aria-describedby={problemOf("title") ? "title-problem" : undefined}
        />
        <FieldProblem id="title" text={problemOf("title")} />

        <fieldset className="mt-8 min-w-0">
          <legend className="font-bold">Who paid?</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {[...meFirst, { id: MANY, label: "More than one" }].map(({ id, label }) => (
              <PillRadio
                key={id}
                name="payer"
                label={label}
                checked={bill.payer === id}
                onPick={() => change({ payer: id })}
                className="max-w-full rounded-[1.375rem] px-5"
              />
            ))}
          </div>
          {bill.payer === MANY && (
            <>
              <FieldProblem id="paid" text={problemOf("paid")} />
              <AmountList
                field="paid"
                people={meFirst}
                texts={form.paid}
                onChange={(paid) => change({ paid })}
                hasProblem={problemOf("paid") !== ""}
              />
              <p role="status" className="mt-2 font-bold">
                {bill.hasTotal && !bill.paid.wrongId && totalText(bill.paid.rows, bill.total)}
              </p>
            </>
          )}
        </fieldset>
      </div>

      {/* -mt-8 takes away the space above the first part, so both columns start at the top. */}
      <div className="lg:-mt-8">
        {!form.isTreat && (
          <SplitPicker
            form={form}
            bill={bill}
            people={people}
            change={change}
            problem={problemOf("split") || problemOf("exact")}
          />
        )}

        <label className="mt-8 flex min-h-14 cursor-pointer items-center gap-3 rounded-[14px] bg-sun px-5 py-3">
          <input
            type="checkbox"
            className="checkbox"
            checked={form.isTreat}
            onChange={(event) => change({ isTreat: event.target.checked })}
          />
          <span className="min-w-0 flex-1">
            <span className="block font-bold wrap-anywhere">{treatText(bill.payers, data)}</span>
            <span className="block text-sm">
              {form.isTreat ? "Nobody owes anything" : "Keep the memory, skip the debt"}
            </span>
          </span>
        </label>

        <label htmlFor="date" className="mt-8 block font-bold">
          When?
        </label>
        <input
          id="date"
          type="date"
          className="input mt-2 min-w-0 appearance-none"
          value={form.date}
          onChange={(event) => change({ date: event.target.value })}
          max="9999-12-31"
          aria-describedby={problemOf("date") ? "date-problem" : undefined}
        />
        <FieldProblem id="date" text={problemOf("date")} />

        <label htmlFor="note" className="mt-8 block font-bold">
          Note (optional)
        </label>
        <textarea
          id="note"
          className="input mt-2 h-24 py-3"
          value={form.note}
          onChange={(event) => change({ note: event.target.value })}
          maxLength={200}
        />

        {saveError && (
          <p role="alert" className="mt-6 font-bold text-owe wrap-anywhere">
            {saveError}
          </p>
        )}
        {/* Never disabled: a tap shows what is missing, and a second tap while saving does nothing. */}
        <button type="submit" className="button button-main mt-6">
          {busy ? "Saving..." : "Save"}
        </button>
      </div>
    </form>
  );
}
