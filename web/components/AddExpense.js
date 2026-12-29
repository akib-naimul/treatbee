"use client"; // this part runs in the browser

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import AmountList from "@/components/AmountList";
import BackLink from "@/components/BackLink";
import FieldProblem from "@/components/FieldProblem";
import GroupClosed from "@/components/GroupClosed";
import GroupNotFound from "@/components/GroupNotFound";
import LoadStatus from "@/components/LoadStatus";
import PillRadio from "@/components/PillRadio";
import SplitPicker from "@/components/SplitPicker";
import { api } from "@/lib/api";
import { readDraft, removeDraft, saveDraft } from "@/lib/draft";
import { MANY, emptyForm, findProblems, hasTypedText, readForm, totalText } from "@/lib/expenseForm";
import { nameOf, treatText } from "@/lib/expenses";
import { TAKA_SIGN } from "@/lib/money";
import { useLoad } from "@/lib/useLoad";

export default function AddExpense({ groupId }) {
  const path = `/groups/${encodeURIComponent(groupId)}`;
  // Fresh data keeps the shares right when a friend adds a bill or joins while I type.
  const { data, error, tryAgain } = useLoad(path, { refresh: true });

  if (error?.code === "GROUP_NOT_FOUND") return <GroupNotFound />;
  if (data?.group.status === "closed") return <GroupClosed path={path} name={data.group.name} />;

  return (
    <main className="page pt-6">
      {/* "flex" lets a long group name get shorter, so it never makes the page wider. */}
      <div className="flex">
        <BackLink href={path} text={data ? data.group.name : "Back to the group"} />
      </div>
      <h1 className="page-title mt-4">Add expense</h1>
      <div className="mt-6">
        {data ? (
          <ExpenseForm path={path} data={data} />
        ) : (
          <LoadStatus error={error} tryAgain={tryAgain} />
        )}
      </div>
    </main>
  );
}

function ExpenseForm({ path, data }) {
  const router = useRouter();
  const groupId = data.group.id;

  const [draft] = useState(() => readDraft(groupId)); // the bill that was not saved, or null
  const [form, setForm] = useState({ ...emptyForm(), ...draft?.form });
  // One id for this bill. Trying again sends the same one, so the bill is never saved twice.
  const [requestId, setRequestId] = useState(() => draft?.requestId || crypto.randomUUID());
  const [isOldDraft, setIsOldDraft] = useState(draft !== null); // show "We kept your bill"
  const [tried, setTried] = useState(false); // after the first "Save" we show what is missing
  const [saveError, setSaveError] = useState(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false); // changes at once, so a double tap cannot send twice

  const { members, myMemberId } = data;
  const bill = readForm(form, data);
  const problems = findProblems(form, bill, data);
  const problemOf = (field) => (tried && problems.find((one) => one.field === field)?.text) || "";

  const people = members.map(({ id }) => ({ id, label: nameOf(id, data) }));
  const isMe = ({ id }) => id === myMemberId;
  const meFirst = [...people.filter(isMe), ...people.filter((person) => !isMe(person))];

  // Change a part of the form, and keep it on this phone.
  function change(newValues) {
    if (sending.current) return; // the bill is on its way, so it must not change now
    const newForm = { ...form, ...newValues };
    setForm(newForm);
    if (hasTypedText(newForm)) saveDraft(groupId, { requestId, form: newForm });
    else removeDraft(groupId);
  }

  function startNew() {
    if (sending.current) return;
    removeDraft(groupId);
    setForm(emptyForm());
    setRequestId(crypto.randomUUID());
    setIsOldDraft(false);
    setTried(false);
    setSaveError(null);
    document.getElementById("amount").focus();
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
    setSaveError(null);
    try {
      await api(`${path}/expenses`, {
        method: "POST",
        body: {
          requestId,
          title: form.title,
          date: form.date,
          note: form.note,
          amount: bill.total,
          payers: bill.payers,
          splitType: form.isTreat ? "treat" : form.splitType,
          people: bill.people,
        },
      });
      removeDraft(groupId);
      router.replace(path); // the button stays off until the group opens
    } catch (problem) {
      if (problem.code === "ALREADY_SAVED") removeDraft(groupId);
      setSaveError(problem);
      setBusy(false);
      sending.current = false;
    }
  }

  if (saveError?.code === "ALREADY_SAVED") {
    return <AlreadySaved path={path} message={saveError.message} />;
  }

  // Long amounts get smaller, so they always fit on the line.
  const amountSize = `${Math.min(3.5, 21 / Math.max(form.amount.length, 1))}rem`;

  return (
    // noValidate: we show our own messages, not the ones of the browser.
    <form onSubmit={save} noValidate>
      {isOldDraft && (
        <div className="mb-6 rounded-[14px] border-[1.5px] border-ink px-5 py-3">
          <p className="font-bold">We kept your unsaved bill.</p>
          <button type="button" className="text-link" onClick={startNew}>
            Start a new one
          </button>
        </div>
      )}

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
          {saveError.message}
        </p>
      )}
      {/* Never disabled: a tap shows what is missing, and a second tap while saving does nothing. */}
      <button type="submit" className="button button-main mt-6">
        {busy ? "Saving..." : "Save"}
      </button>
    </form>
  );
}

// An earlier try did work, and only the answer got lost.
function AlreadySaved({ path, message }) {
  const link = useRef(null);
  useEffect(() => link.current.focus(), []); // the "Save" button is gone, so move the focus

  return (
    <>
      <p role="alert" className="font-bold">
        {message}
      </p>
      <Link ref={link} href={path} replace className="button button-main mt-6">
        Go to the group
      </Link>
    </>
  );
}
