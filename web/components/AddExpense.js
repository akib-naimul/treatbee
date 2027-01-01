"use client"; // this part runs in the browser

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import BackLink from "@/components/BackLink";
import ExpenseForm from "@/components/ExpenseForm";
import FormMessage from "@/components/FormMessage";
import GroupClosed from "@/components/GroupClosed";
import GroupNotFound from "@/components/GroupNotFound";
import LoadStatus from "@/components/LoadStatus";
import { api } from "@/lib/api";
import { readDraft, removeDraft, saveDraft } from "@/lib/draft";
import { emptyForm, hasTypedText } from "@/lib/expenseForm";
import { prepareData } from "@/lib/nextPage";
import { useLoad } from "@/lib/useLoad";

export default function AddExpense({ groupId }) {
  const path = `/groups/${encodeURIComponent(groupId)}`;
  // Fresh data keeps the shares right when a friend adds a bill or joins while I type.
  const { data, error, tryAgain, askQuietly } = useLoad(path, { refresh: true });

  if (error?.code === "GROUP_NOT_FOUND") return <GroupNotFound />;
  if (data?.group.status === "closed") return <GroupClosed path={path} name={data.group.name} />;

  return (
    <main className="page page-wide pt-6">
      {/* "flex" lets a long group name get shorter, so it never makes the page wider. */}
      <div className="flex">
        <BackLink href={path} text={data ? data.group.name : "Back to the group"} />
      </div>
      <h1 className="page-title mt-4">Add expense</h1>
      <div className="mt-6">
        {data ? (
          <NewExpense path={path} data={data} loadAgain={() => askQuietly.current()} />
        ) : (
          <LoadStatus error={error} tryAgain={tryAgain} />
        )}
      </div>
    </main>
  );
}

// The form for a new bill, with a draft that stays on this phone until the bill is saved.
function NewExpense({ path, data, loadAgain }) {
  const router = useRouter();
  const groupId = data.group.id;

  const [draft, setDraft] = useState(() => readDraft(groupId)); // the bill that was not saved, or null
  // One id for this bill. Trying again sends the same one, so the bill is never saved twice.
  const [requestId, setRequestId] = useState(() => draft?.requestId || crypto.randomUUID());
  const [alreadySaved, setAlreadySaved] = useState(""); // the message of ALREADY_SAVED
  const sending = useRef(false);

  function keepDraft(form) {
    if (hasTypedText(form)) saveDraft(groupId, { requestId, form });
    else removeDraft(groupId);
  }

  function startNew() {
    if (sending.current) return;
    removeDraft(groupId);
    setDraft(null);
    setRequestId(crypto.randomUUID()); // it is also the key of the form, so the form starts empty
  }

  async function save(bill) {
    sending.current = true;
    router.prefetch(path); // the next page, but not its data: nothing is saved yet
    try {
      await api(`${path}/expenses`, { method: "POST", body: { requestId, ...bill } });
      removeDraft(groupId);
      await prepareData(path);
      router.replace(path);
    } catch (problem) {
      sending.current = false;
      // Somebody left or was merged while I was typing.
      if (["PERSON_NOT_IN_GROUP", "PEOPLE_MERGED"].includes(problem.code)) loadAgain();
      if (problem.code !== "ALREADY_SAVED") throw problem; // the form shows it
      // An earlier try did work, and only the answer got lost.
      removeDraft(groupId);
      setAlreadySaved(problem.message);
    }
  }

  if (alreadySaved) {
    return <FormMessage message={alreadySaved} href={path} linkText="Go to the group" />;
  }

  return (
    <>
      {draft && (
        <div className="mb-6 rounded-[14px] border-[1.5px] border-ink px-5 py-3">
          <p className="font-bold">We kept your unsaved bill.</p>
          <button type="button" className="text-link" onClick={startNew}>
            Start a new one
          </button>
        </div>
      )}
      <ExpenseForm
        key={requestId}
        data={data}
        splitSeed={data.nextSplitSeed}
        firstForm={{ ...emptyForm(), ...draft?.form }}
        onChange={keepDraft}
        onSave={save}
      />
    </>
  );
}
