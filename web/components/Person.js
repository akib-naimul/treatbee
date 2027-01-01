"use client"; // this part runs in the browser

import { useRouter } from "next/navigation";
import { useState } from "react";
import { flushSync } from "react-dom";
import BackLink from "@/components/BackLink";
import ConfirmDialog from "@/components/ConfirmDialog";
import FieldProblem from "@/components/FieldProblem";
import FormMessage from "@/components/FormMessage";
import GroupNotFound from "@/components/GroupNotFound";
import LeaveGroup from "@/components/LeaveGroup";
import LoadStatus from "@/components/LoadStatus";
import Message from "@/components/Message";
import PersonCircle from "@/components/PersonCircle";
import SaveButton from "@/components/SaveButton";
import { api } from "@/lib/api";
import { removeDraft } from "@/lib/draft";
import { findMerged, findPerson } from "@/lib/expenses";
import { checkName } from "@/lib/names";
import { prepareData } from "@/lib/nextPage";
import { balanceText, mergedIntoText, roleText, titleOf } from "@/lib/people";
import { setSavedMessage } from "@/lib/savedMessage";
import { useLoad } from "@/lib/useLoad";
import { useSaveForm } from "@/lib/useSaveForm";

// One person of the group: the name, the balance, and how to leave the group or remove somebody.
export default function Person({ groupId, memberId }) {
  const path = `/groups/${encodeURIComponent(groupId)}`;
  const memberPath = `${path}/members/${encodeURIComponent(memberId)}`; // the address in the API
  const router = useRouter();
  const { data, error, setData, tryAgain } = useLoad(path, { refresh: true });
  const [message, setMessage] = useState({ text: "" }); // what just happened
  const [leaving, setLeaving] = useState(false); // true while I leave, or give my name back
  const [saves, setSaves] = useState(0); // the form starts fresh after every saved name

  // While I am leaving, "not found" is normal: I am not in the group any more.
  if (error?.code === "GROUP_NOT_FOUND" && !leaving) return <GroupNotFound />;

  if (!data) {
    return (
      <Page path={path}>
        <LoadStatus error={error} tryAgain={tryAgain} />
      </Page>
    );
  }

  const person = findPerson(memberId, data);
  const isHere = data.members.some(({ id }) => id === memberId);
  if (!isHere) {
    let gone = person ? `${person.name} has left this group.` : "We could not find this person.";
    if (findMerged(memberId, data)) gone = mergedIntoText(person, data);
    return (
      <Page path={path}>
        {/* While I am leaving, this is me, and the next page opens in a moment. */}
        {!leaving && (
          <FormMessage message={gone} href={`${path}/people`} linkText="See all people" />
        )}
      </Page>
    );
  }

  const { group, balances, myMemberId } = data;
  const isClosed = group.status === "closed";
  const isMe = memberId === myMemberId;
  const iAmOwner = myMemberId === group.ownerMemberId;
  const { amount } = balances.find((row) => row.memberId === memberId);

  // Load the group again and say what happened. A button can go away with it, so the message
  // gets the focus.
  async function showNewest(text) {
    const newData = await api(path);
    flushSync(() => {
      setData(newData);
      setMessage({ text });
    });
  }

  async function saveName(name) {
    await api(memberPath, { method: "PATCH", body: { name } });
    await showNewest("The name is saved.");
    setSaves((old) => old + 1);
  }

  const disconnect = () => api(`${memberPath}/disconnect`, { method: "POST" });

  // "That's not me": give the name back and go to the join page to pick the right one.
  async function giveNameBack() {
    setLeaving(true);
    try {
      const { token } = await api(`${path}/link`); // first, because later I cannot get it
      await disconnect();
      router.replace(`/join/${token}`);
    } catch (problem) {
      setLeaving(false);
      throw problem; // the dialog shows it
    }
  }

  // I leave, or I remove this person.
  async function leave(newOwnerId) {
    setLeaving(isMe);
    try {
      await api(memberPath, { method: "DELETE", body: newOwnerId && { newOwnerId } });
    } catch (problem) {
      // Not found: I am out already. Maybe an earlier try did work, and only the answer got lost.
      const isOut = isMe && problem.code === "GROUP_NOT_FOUND";
      if (!isOut) {
        setLeaving(false);
        if (problem.status !== 409) throw problem; // the dialog shows it
        return showNewest(problem.message); // a friend was faster, for example with a new bill
      }
    }

    if (isMe) {
      removeDraft(groupId); // my unsaved bill must not stay on this phone
      setSavedMessage(`You left ${group.name}.`);
      await prepareData("/auth/me", "/groups");
      router.replace("/");
    } else {
      setSavedMessage(`You removed ${person.name}.`);
      await prepareData(path);
      router.replace(`${path}/people`);
    }
  }

  return (
    <Page path={path}>
      {message.text && <Message message={message} />}
      <div className="mt-2">
        <PersonCircle name={person.name} isMe={isMe} joined={person.joined} big />
      </div>
      <h1 className="page-title mt-4 wrap-anywhere">{titleOf(person, data)}</h1>
      <p className="mt-1">{roleText(person, data)}</p>
      <p className={`mt-4 text-xl leading-snug font-bold wrap-anywhere ${balanceColor(amount)}`}>
        {balanceText(memberId, amount, data)}
      </p>

      {(isMe || iAmOwner) && !isClosed && (
        <NameForm key={saves} person={person} members={data.members} onSave={saveName} />
      )}

      {/* In a closed group nobody can join again, so I would lose the group. */}
      {isMe && !iAmOwner && !isClosed && (
        <div className="mt-6">
          <ConfirmDialog
            openText="That's not me"
            openClass="text-link"
            title={`Not ${person.name}?`}
            text="Your name stays in the group. You can pick another name after this."
            confirmText="That's not me"
            onConfirm={giveNameBack}
          />
        </div>
      )}
      {iAmOwner && !isMe && person.joined && (
        <div className="mt-6">
          <ConfirmDialog
            openText="Disconnect"
            openLabel={`Disconnect ${person.name}`}
            openClass="text-link"
            title={`Disconnect ${person.name}?`}
            text={`${person.name} can no longer open this group. The name and the bills stay. If a stranger took this name, also make a new link.`}
            confirmText="Disconnect"
            onConfirm={async () => {
              await disconnect();
              await showNewest(`${person.name} is disconnected.`);
            }}
          />
        </div>
      )}

      {(isMe || iAmOwner) && <LeaveGroup person={person} data={data} path={path} onLeave={leave} />}
    </Page>
  );
}

function balanceColor(amount) {
  if (amount === 0) return "";
  return amount > 0 ? "text-get" : "text-owe"; // the words say it too
}

function Page({ path, children }) {
  return (
    <main className="page pt-6">
      <BackLink href={`${path}/people`} text="People" />
      <div className="mt-4">{children}</div>
    </main>
  );
}

// The name can also change on another phone while this page is open.
function NameForm({ person, members, onSave }) {
  const [typed, setTyped] = useState(null); // null: I did not change the saved name
  const value = typed ?? person.name;
  const others = members.filter(({ id }) => id !== person.id).map(({ name }) => name);
  const text = value.trim() ? checkName(value.trim(), others) : "Please enter a name.";
  const problems = text ? [{ field: "name", text, focusId: "person-name" }] : [];
  const { problemOf, saveError, busy, isSending, save } = useSaveForm(problems, () =>
    onSave(value),
  );
  const problem = problemOf("name");

  return (
    // noValidate: we show our own message, not the one of the browser.
    <form onSubmit={save} noValidate className="mt-8">
      <label htmlFor="person-name" className="font-bold">
        Name
      </label>
      <input
        id="person-name"
        className="input mt-2"
        value={value}
        onChange={(event) => !isSending() && setTyped(event.target.value)}
        maxLength={40}
        autoComplete="off"
        autoCapitalize="words"
        aria-describedby={problem ? "person-name-problem" : undefined}
      />
      <FieldProblem id="person-name" text={problem} />
      <SaveButton busy={busy} error={saveError} />
    </form>
  );
}
