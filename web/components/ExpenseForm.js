import { useState } from "react";
import AmountInput from "@/components/AmountInput";
import AmountList from "@/components/AmountList";
import DateAndNote from "@/components/DateAndNote";
import FieldProblem from "@/components/FieldProblem";
import PillGroup from "@/components/PillGroup";
import SaveButton from "@/components/SaveButton";
import SplitPicker from "@/components/SplitPicker";
import {
  MANY,
  findMergedSince,
  findProblems,
  readForm,
  totalText,
  withoutMerged,
} from "@/lib/expenseForm";
import { nameOf, treatText } from "@/lib/expenses";
import { mergedIntoText } from "@/lib/people";
import { useSaveForm } from "@/lib/useSaveForm";

// The form of a bill, for adding and for editing.
// `data` has the members and which one is me. `splitSeed` decides who gets the extra taka.
// `firstForm` is what is filled in at the start, and `onChange` gets the form after each change.
// `onSave` sends the bill and opens the next page. If it fails, the error shows above "Save".
export default function ExpenseForm({ data, splitSeed, firstForm, onChange, onSave }) {
  const [typed, setForm] = useState(firstForm);
  const [mergedNames, setMergedNames] = useState(""); // stays after my next change

  // Somebody in this form is another person now. We say it above "Save", so nothing changes silently.
  const newNames = findMergedSince(typed, data).map((old) => mergedIntoText(old, data)).join(" ");
  if (newNames && newNames !== mergedNames) setMergedNames(newNames); // React runs this again at once
  const form = withoutMerged(typed, data);

  const { members, myMemberId } = data;
  const bill = readForm(form, data, splitSeed);
  const problems = findProblems(form, bill, data);
  const { problemOf, saveError, busy, isSending, save } = useSaveForm(problems, () =>
    onSave({
      title: form.title,
      date: form.date,
      note: form.note,
      amount: bill.total,
      payers: bill.payers,
      splitType: form.isTreat ? "treat" : form.splitType,
      people: bill.people,
    }),
  );

  const people = members.map(({ id }) => ({ id, label: nameOf(id, data) }));
  const isMe = ({ id }) => id === myMemberId;
  const meFirst = [...people.filter(isMe), ...people.filter((person) => !isMe(person))];

  function change(newValues) {
    if (isSending()) return; // the bill is on its way, so it must not change now
    const newForm = { ...form, ...newValues, memberIds: members.map(({ id }) => id) };
    setForm(newForm);
    onChange?.(newForm);
  }

  return (
    // noValidate: we show our own messages, not the ones of the browser.
    <form onSubmit={save} noValidate className="columns-laptop">
      <div>
        <AmountInput
          label="How much?"
          value={form.amount}
          onChange={(amount) => change({ amount })}
          problem={problemOf("amount")}
          autoFocus
        />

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

        <PillGroup
          field="payer"
          legend="Who paid?"
          options={[...meFirst, { id: MANY, label: "More than one" }]}
          picked={bill.payer}
          onPick={(payer) => change({ payer })}
          problem={problemOf("payer")}
        >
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
        </PillGroup>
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

        <DateAndNote
          date={form.date}
          onDate={(date) => change({ date })}
          problem={problemOf("date")}
          note={form.note}
          onNote={(note) => change({ note })}
        />
        <div role="status">
          {mergedNames && (
            <p className="mt-6 rounded-[14px] border-[1.5px] border-ink px-5 py-3 font-bold wrap-anywhere">
              {mergedNames} Please check who paid and who shares this bill.
            </p>
          )}
        </div>
        <SaveButton busy={busy} error={saveError} />
      </div>
    </form>
  );
}
