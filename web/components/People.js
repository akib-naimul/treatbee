"use client"; // this part runs in the browser

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import AddNameForm from "@/components/AddNameForm";
import BackLink from "@/components/BackLink";
import BringBack from "@/components/BringBack";
import GroupNotFound from "@/components/GroupNotFound";
import LoadStatus from "@/components/LoadStatus";
import Message from "@/components/Message";
import PersonCircle from "@/components/PersonCircle";
import PersonRow from "@/components/PersonRow";
import { api } from "@/lib/api";
import { splitNames } from "@/lib/names";
import { canMerge, roleText, titleOf } from "@/lib/people";
import { getSavedMessage, setSavedMessage } from "@/lib/savedMessage";
import { useLoad } from "@/lib/useLoad";

export default function People({ groupId }) {
  const path = `/groups/${encodeURIComponent(groupId)}`;
  const { data, error, setData, tryAgain } = useLoad(path, { refresh: true });
  // What just happened. At the start it is from the page of a person: "You removed Nusrat."
  const [message, setMessage] = useState(() => ({ text: getSavedMessage() }));
  useEffect(() => setSavedMessage(""), []); // show it only once

  if (error?.code === "GROUP_NOT_FOUND") return <GroupNotFound />;

  if (!data) {
    return (
      <main className="page pt-6">
        <BackLink href={path} text="Back to the group" />
        <div className="mt-4">
          <LoadStatus error={error} tryAgain={tryAgain} />
        </div>
      </main>
    );
  }

  const { group, myMemberId, members, formerMembers } = data;
  const isClosed = group.status === "closed";
  const iAmOwner = myMemberId === group.ownerMemberId;

  // Show a new or changed member without loading the page again.
  function showMember(member) {
    setData((old) => {
      const isInList = old.members.some(({ id }) => id === member.id);
      return {
        ...old,
        members: isInList
          ? old.members.map((other) => (other.id === member.id ? member : other))
          : [...old.members, member],
      };
    });
  }

  // "Bring back" goes away with its row, so the message gets the focus.
  async function showBack(person) {
    const newData = await api(path);
    flushSync(() => {
      setData(newData);
      setMessage({ text: `${person.name} is back.` });
    });
  }

  return (
    <main className="page pt-6">
      {/* "flex" lets a long group name get shorter, so it never makes the page wider. */}
      <div className="flex">
        <BackLink href={path} text={group.name} />
      </div>
      <h1 className="page-title mt-4">People</h1>
      {message.text && <Message message={message} />}
      {!isClosed && (
        <Link href={`${path}/invite`} className="button button-main mt-6">
          Invite people
        </Link>
      )}

      <ul className="mt-6">
        {members.map((member) => (
          <PersonRow
            key={member.id}
            name={member.name}
            title={titleOf(member, data)}
            text={roleText(member, data)}
            isMe={member.id === myMemberId}
            joined={member.joined}
            href={`${path}/people/${member.id}`}
          />
        ))}
      </ul>

      {!isClosed && (
        <div className="mt-6">
          <AddSomeone path={path} onAdded={showMember} />
        </div>
      )}

      {canMerge(data) && (
        <section className="mt-8 rounded-[18px] border-[1.5px] border-ink p-4">
          <h2 className="font-display text-2xl leading-tight font-bold">Same person twice?</h2>
          <p className="mt-2">
            If Tanvir joined as a new person by mistake, merge the two. All bills move to one name.
          </p>
          <Link href={`${path}/people/merge`} className="button button-second mt-4">
            Merge two people
          </Link>
        </section>
      )}

      {formerMembers.length > 0 && (
        <>
          <h2 className="mt-8 font-display text-2xl font-bold">People who left</h2>
          <ul className="mt-2">
            {formerMembers.map((person) => (
              <FormerRow key={person.id} person={person} data={data}>
                {iAmOwner && !isClosed && !person.joined && (
                  <BringBack person={person} path={path} onDone={() => showBack(person)} />
                )}
              </FormerRow>
            ))}
          </ul>
        </>
      )}

      {iAmOwner && (
        <Link href={`${path}/settings`} className="text-link mt-6">
          Group settings
        </Link>
      )}
    </main>
  );
}

// Somebody who left. `children` is the button below the name, if there is one.
function FormerRow({ person, data, children }) {
  return (
    <li>
      <div className="flex items-center gap-3 py-2">
        <PersonCircle name={person.name} joined={person.joined} />
        <div className="min-w-0 flex-1">
          <p className="leading-snug font-bold wrap-anywhere">{titleOf(person, data)}</p>
          <p className="text-sm">
            {person.joined ? "Can come back with the invite link" : "Never joined"}
          </p>
        </div>
      </div>
      {children}
    </li>
  );
}

function AddSomeone({ path, onAdded }) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef(null);

  // Add the names one by one. If one fails, it stays in the input with the names after it.
  async function addTypedNames() {
    const names = splitNames(typed);
    if (busy || names.length === 0) return;

    setBusy(true);
    setError("");
    try {
      while (names.length > 0) {
        const { member } = await api(`${path}/members`, {
          method: "POST",
          body: { name: names[0] },
        });
        onAdded(member);
        names.shift();
      }
    } catch (problem) {
      setError(problem.message);
    }
    setTyped(names.join(", "));
    setBusy(false);
  }

  return (
    <AddNameForm
      label="Add someone"
      value={typed}
      onChange={setTyped}
      onAdd={addTypedNames}
      error={error}
      busy={busy}
      inputRef={input}
    />
  );
}
