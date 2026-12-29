"use client"; // this part runs in the browser

import { useRouter } from "next/navigation";
import { useState } from "react";
import AmountInput from "@/components/AmountInput";
import BackLink from "@/components/BackLink";
import DateAndNote from "@/components/DateAndNote";
import FormMessage from "@/components/FormMessage";
import GroupClosed from "@/components/GroupClosed";
import GroupNotFound from "@/components/GroupNotFound";
import LoadStatus from "@/components/LoadStatus";
import PayCircles from "@/components/PayCircles";
import PillGroup from "@/components/PillGroup";
import SaveButton from "@/components/SaveButton";
import { api } from "@/lib/api";
import { nameOf } from "@/lib/expenses";
import { parseTaka } from "@/lib/money";
import {
  findPaymentProblems,
  mayRecord,
  pickPerson,
  startForm,
  tooMuchText,
} from "@/lib/paymentForm";
import { METHODS, paidWhomText, savedText } from "@/lib/payments";
import { setSavedMessage } from "@/lib/savedMessage";
import { useLoad } from "@/lib/useLoad";
import { useSaveForm } from "@/lib/useSaveForm";

// `from` and `to` are member ids from the address. Both are "" if the page has to ask.
export default function RecordPayment({ groupId, from, to }) {
  const path = `/groups/${encodeURIComponent(groupId)}`;
  // Fresh data keeps the warning right when a friend adds a bill or a payment while I type.
  const { data, error, tryAgain } = useLoad(path, { refresh: true });
  const [alreadySaved, setAlreadySaved] = useState(""); // the message of ALREADY_SAVED

  if (error?.code === "GROUP_NOT_FOUND") return <GroupNotFound />;
  if (data?.group.status === "closed") return <GroupClosed path={path} name={data.group.name} />;

  function content() {
    if (!data) return <LoadStatus error={error} tryAgain={tryAgain} />;

    let message = alreadySaved;
    if (!message && (from || to) && !mayRecord({ from, to }, data)) {
      message = "You cannot record this payment. Please choose it again in Settle up.";
    }
    if (!message && data.members.length === 1) message = "You are alone in this group.";
    if (message) {
      return <FormMessage message={message} href={`${path}/settle`} linkText="Go to Settle up" />;
    }
    return (
      <PaymentForm path={path} data={data} from={from} to={to} onAlreadySaved={setAlreadySaved} />
    );
  }

  return (
    <main className="page pt-6">
      <BackLink href={`${path}/settle`} text="Settle up" />
      <h1 className="page-title mt-4">Record a payment</h1>
      <div className="mt-6">{content()}</div>
    </main>
  );
}

function PaymentForm({ path, data, from, to, onAlreadySaved }) {
  const router = useRouter();
  const [form, setForm] = useState(() => startForm(from, to, data));
  // One id for this payment. Trying again sends the same one, so it is never saved twice.
  const [requestId] = useState(() => crypto.randomUUID());

  const { members, myMemberId } = data;
  const isMe = ({ id }) => id === myMemberId;
  const people = [...members.filter(isMe), ...members.filter((member) => !isMe(member))].map(
    ({ id }) => ({ id, label: nameOf(id, data) }),
  );
  const problems = findPaymentProblems(form, people[0].id);
  const { problemOf, saveError, busy, isSending, save } = useSaveForm(problems, send);

  function change(newValues) {
    if (isSending()) return; // the payment is on its way, so it must not change now
    setForm({ ...form, ...newValues });
  }

  async function send() {
    const body = {
      requestId,
      from: form.from,
      to: form.to,
      amount: parseTaka(form.amount),
      method: form.method,
      paidOn: form.paidOn,
      note: form.note,
    };
    try {
      const { payment } = await api(`${path}/settlements`, { method: "POST", body });
      setSavedMessage(savedText(payment, data));
      router.replace(`${path}/settle`);
    } catch (problem) {
      if (problem.code !== "ALREADY_SAVED") throw problem; // the form shows it
      onAlreadySaved(problem.message); // an earlier try did work, and only the answer got lost
    }
  }

  const hasBoth = form.from !== "" && form.to !== "";
  const warning = tooMuchText(form, data);

  let buttonText = "Save"; // the owner, for two other people
  let howText = "Save it here after the money was paid.";
  if (hasBoth && form.from === myMemberId) {
    const name = nameOf(form.to, data);
    buttonText = `I paid ${name}`;
    howText = `Pay ${name} first, then save it here.`;
  } else if (hasBoth && form.to === myMemberId) {
    buttonText = "I got it";
    howText = "Save it here after you got the money.";
  }

  return (
    // noValidate: we show our own messages, not the ones of the browser.
    <form onSubmit={save} noValidate>
      {!from && (
        <div className="mb-8">
          <PillGroup
            field="from"
            legend="Who paid?"
            options={people}
            picked={form.from}
            onPick={(id) => change(pickPerson(form, "from", id, data))}
            problem={problemOf("from")}
          />
          <PillGroup
            field="to"
            legend="Who got the money?"
            options={people}
            picked={form.to}
            onPick={(id) => change(pickPerson(form, "to", id, data))}
            problem={problemOf("to")}
          />
        </div>
      )}

      {hasBoth && (
        <div className="mb-8 flex items-center gap-3">
          <PayCircles from={form.from} to={form.to} data={data} />
          <p className="min-w-0 flex-1 font-display text-2xl leading-tight font-bold wrap-anywhere">
            {paidWhomText(form, data)}
          </p>
        </div>
      )}

      <AmountInput
        label="Amount"
        value={form.amount}
        onChange={(amount) => change({ amount })}
        problem={problemOf("amount")}
      />
      {form.suggested && <p className="mt-2">Paid only part of it? Change the amount.</p>}
      <div role="status">
        {warning && (
          <p className="mt-3 rounded-[14px] border-[1.5px] border-ink px-5 py-3 font-bold wrap-anywhere">
            {warning}
          </p>
        )}
      </div>

      <PillGroup
        field="method"
        legend="How?"
        options={METHODS}
        picked={form.method}
        onPick={(method) => change({ method })}
      />
      <DateAndNote
        date={form.paidOn}
        onDate={(paidOn) => change({ paidOn })}
        problem={problemOf("date")}
        note={form.note}
        onNote={(note) => change({ note })}
      />

      <p className="mt-6 wrap-anywhere">
        Treatbee doesn&apos;t move money. {howText} Never write a PIN or OTP here.
      </p>
      <SaveButton text={buttonText} busy={busy} error={saveError} />
    </form>
  );
}
