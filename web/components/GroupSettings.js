"use client"; // this part runs in the browser

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import BackLink from "@/components/BackLink";
import ConfirmDialog from "@/components/ConfirmDialog";
import FieldProblem from "@/components/FieldProblem";
import GroupNotFound from "@/components/GroupNotFound";
import LoadStatus from "@/components/LoadStatus";
import Message from "@/components/Message";
import OpenAgain from "@/components/OpenAgain";
import SaveButton from "@/components/SaveButton";
import { api } from "@/lib/api";
import { removeDraft } from "@/lib/draft";
import { nameOf } from "@/lib/expenses";
import { prepareData } from "@/lib/nextPage";
import { openMoneyText } from "@/lib/openMoney";
import { useLoad } from "@/lib/useLoad";
import { useSaveForm } from "@/lib/useSaveForm";

const CLOSE_TEXT =
  "Nobody can add bills or payments any more. Everybody can still read everything. You can open it again.";

// Rename, close, open again and delete a group. Only for the owner.
export default function GroupSettings({ groupId }) {
  const path = `/groups/${encodeURIComponent(groupId)}`;
  const router = useRouter();
  const { data, error, setData, tryAgain } = useLoad(path, { refresh: true });
  const [message, setMessage] = useState({ text: "" }); // what just happened
  const [deleting, setDeleting] = useState(false); // true while I delete the group
  const [saves, setSaves] = useState(0); // the form starts fresh after every saved name

  // The group is gone, so its unsaved bill must not stay on this phone. Also if only the answer
  // of the server got lost, or if I deleted the group in another tab.
  const isGone = error?.code === "GROUP_NOT_FOUND";
  useEffect(() => {
    if (isGone) removeDraft(groupId);
  }, [isGone, groupId]);

  // While I am deleting, "not found" is normal.
  if (isGone && !deleting) return <GroupNotFound />;

  if (!data) {
    return (
      <Page path={path}>
        <LoadStatus error={error} tryAgain={tryAgain} />
      </Page>
    );
  }

  const { group, members, myMemberId } = data;
  const isClosed = group.status === "closed";
  const othersJoined = members.some((member) => member.joined && member.id !== myMemberId);

  if (myMemberId !== group.ownerMemberId) {
    return (
      <Page path={path} group={group}>
        <p className="wrap-anywhere">Only {nameOf(group.ownerMemberId, data)} can change the group.</p>
      </Page>
    );
  }

  // Load the group again and say what happened. The part with the button can go away, so the
  // message gets the focus.
  async function showNewest(text) {
    const newData = await api(path);
    flushSync(() => {
      setData(newData);
      setMessage({ text });
    });
  }

  async function afterNewName() {
    await showNewest("The name is saved.");
    setSaves((old) => old + 1);
  }

  async function closeGroup() {
    await api(path, { method: "PATCH", body: { status: "closed" } });
    await showNewest("This group is closed now.");
  }

  async function deleteGroup() {
    setDeleting(true);
    try {
      await api(path, { method: "DELETE" });
    } catch (problem) {
      // Not found: an earlier try did work, and only the answer got lost.
      if (problem.code !== "GROUP_NOT_FOUND") {
        setDeleting(false);
        if (problem.code !== "OTHERS_JOINED") throw problem; // the dialog shows it
        return showNewest(problem.message); // a friend was faster, so "Delete" goes away
      }
    }
    removeDraft(groupId);
    await prepareData("/groups");
    router.replace("/");
  }

  return (
    <Page path={path} group={group} message={message}>
      {isClosed ? (
        <Section title="This group is closed">
          <p className="mt-2">Nobody can change anything now. Everybody can still read everything.</p>
          <OpenAgain path={path} onOpened={() => showNewest("This group is open again.")} />
        </Section>
      ) : (
        <>
          <NameForm key={saves} path={path} name={group.name} onSaved={afterNewName} />
          <Section title="Close this group">
            <p className="mt-2">{CLOSE_TEXT}</p>
            <ConfirmDialog
              openText="Close this group"
              openClass="button button-second mt-4"
              title="Close this group?"
              text={`${openMoneyText(data)} ${CLOSE_TEXT}`.trim()}
              confirmText="Close this group"
              onConfirm={closeGroup}
            />
          </Section>
        </>
      )}

      {!othersJoined && (
        <Section title="Delete this group">
          <p className="mt-2">You can do this because nobody else has joined.</p>
          <ConfirmDialog
            openText="Delete this group"
            openClass="button button-second mt-4"
            title={`Delete "${group.name}"?`}
            text="All its bills and payments are gone for ever."
            confirmText="Delete for ever"
            onConfirm={deleteGroup}
          />
        </Section>
      )}
    </Page>
  );
}

// `group` is not there while it is loading.
function Page({ path, group, message, children }) {
  return (
    <main className="page pt-6">
      {/* "flex" lets a long group name get shorter, so it never makes the page wider. */}
      <div className="flex">
        <BackLink href={path} text={group ? group.name : "Back to the group"} />
      </div>
      <h1 className="page-title mt-4">Group settings</h1>
      {message?.text && <Message message={message} />}
      <div className="mt-6">{children}</div>
    </main>
  );
}

function Section({ title, children }) {
  return (
    <section className="mt-10 first:mt-0">
      <h2 className="font-display text-2xl font-bold">{title}</h2>
      {children}
    </section>
  );
}

// `name` is the saved name. It can also change in another tab while this page is open.
function NameForm({ path, name, onSaved }) {
  const [typed, setTyped] = useState(null); // null: I did not change the saved name
  const value = typed ?? name;
  const problems = value.trim()
    ? []
    : [{ field: "name", text: "Please enter a group name.", focusId: "group-name" }];
  const { problemOf, saveError, busy, isSending, save } = useSaveForm(problems, send);
  const problem = problemOf("name");

  async function send() {
    await api(path, { method: "PATCH", body: { name: value } });
    await onSaved();
  }

  return (
    // noValidate: we show our own message, not the one of the browser.
    <form onSubmit={save} noValidate>
      <label htmlFor="group-name" className="font-bold">
        Name
      </label>
      <input
        id="group-name"
        className="input mt-2"
        value={value}
        onChange={(event) => !isSending() && setTyped(event.target.value)}
        maxLength={60}
        autoComplete="off"
        aria-describedby={problem ? "group-name-problem" : undefined}
      />
      <FieldProblem id="group-name" text={problem} />
      <SaveButton busy={busy} error={saveError} />
    </form>
  );
}
