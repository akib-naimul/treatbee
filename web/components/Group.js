"use client"; // this part runs in the browser

import Link from "next/link";
import { useRef, useState } from "react";
import AddNameForm from "@/components/AddNameForm";
import BackLink from "@/components/BackLink";
import LoadStatus from "@/components/LoadStatus";
import PersonRow from "@/components/PersonRow";
import { api } from "@/lib/api";
import { splitNames } from "@/lib/names";
import { useLoad } from "@/lib/useLoad";

export default function Group({ groupId }) {
  const path = `/groups/${encodeURIComponent(groupId)}`;
  const { data, error, setData, tryAgain } = useLoad(path);

  if (error?.code === "GROUP_NOT_FOUND") {
    return (
      <main className="page">
        <h1 className="font-display text-2xl font-bold">We could not find this group.</h1>
        <Link href="/" className="text-link mt-4">
          Your groups
        </Link>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="page pt-6">
        <BackLink />
        <div className="mt-4">
          <LoadStatus error={error} tryAgain={tryAgain} />
        </div>
      </main>
    );
  }

  const { group, myMemberId, members } = data;

  // Show the new member without loading the page again.
  function showMember(member) {
    setData((old) => ({ ...old, members: [...old.members, member] }));
  }

  function memberText(member) {
    if (member.id === group.ownerMemberId) return "Started this group";
    return member.joined ? "Joined" : "Hasn't joined yet";
  }

  return (
    <main className="page pt-6">
      <BackLink />
      <h1 className="page-title mt-4 wrap-anywhere">{group.name}</h1>

      <h2 className="mt-8 font-display text-2xl font-bold">People</h2>
      <ul className="mt-2">
        {members.map((member) => (
          <PersonRow
            key={member.id}
            name={member.name}
            title={member.id === myMemberId ? `You (${member.name})` : member.name}
            text={memberText(member)}
            isMe={member.id === myMemberId}
            joined={member.joined}
          />
        ))}
      </ul>

      {group.status !== "closed" && (
        <div className="mt-6">
          <AddSomeone path={path} onAdded={showMember} />
        </div>
      )}
    </main>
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
