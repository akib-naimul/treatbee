"use client"; // this part runs in the browser

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import AddNameForm from "@/components/AddNameForm";
import BackLink from "@/components/BackLink";
import ConfirmDialog from "@/components/ConfirmDialog";
import GroupNotFound from "@/components/GroupNotFound";
import LoadStatus from "@/components/LoadStatus";
import PersonRow from "@/components/PersonRow";
import { api } from "@/lib/api";
import { splitNames } from "@/lib/names";
import { useLoad } from "@/lib/useLoad";

export default function People({ groupId }) {
  const path = `/groups/${encodeURIComponent(groupId)}`;
  const router = useRouter();
  const { data, error, setData, tryAgain } = useLoad(path, { refresh: true });
  const [leaving, setLeaving] = useState(false); // true while I give my name back

  // While I am leaving, "not found" is normal: I am not in the group any more.
  if (error?.code === "GROUP_NOT_FOUND" && !leaving) return <GroupNotFound />;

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

  const { group, myMemberId, members } = data;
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

  const disconnect = (member) =>
    api(`${path}/members/${member.id}/disconnect`, { method: "POST" });

  // "That's not me": give the name back and go to the join page to pick the right one.
  async function giveNameBack(me) {
    setLeaving(true);
    try {
      const { token } = await api(`${path}/link`); // first, because later I cannot get it
      await disconnect(me);
      router.replace(`/join/${token}`);
    } catch (problem) {
      setLeaving(false);
      throw problem; // the dialog shows it
    }
  }

  // The button at the end of a row, if there is one.
  function memberButton(member) {
    // In a closed group nobody can join again, so I would lose the group.
    if (member.id === myMemberId && !iAmOwner && !isClosed) {
      return (
        <ConfirmDialog
          openText="That's not me"
          openClass="text-link shrink-0"
          title={`Not ${member.name}?`}
          text="Your name stays in the group. You can pick another name after this."
          confirmText="That's not me"
          onConfirm={() => giveNameBack(member)}
        />
      );
    }
    if (iAmOwner && member.id !== myMemberId && member.joined) {
      return (
        <ConfirmDialog
          openText="Disconnect"
          openLabel={`Disconnect ${member.name}`}
          openClass="text-link shrink-0"
          title={`Disconnect ${member.name}?`}
          text={`${member.name} can no longer open this group. The name and the bills stay. If a stranger took this name, also make a new link.`}
          confirmText="Disconnect"
          onConfirm={async () => showMember((await disconnect(member)).member)}
        />
      );
    }
    return null;
  }

  function memberText(member) {
    if (member.id === group.ownerMemberId) return "Started this group";
    return member.joined ? "Joined" : "Hasn't joined yet";
  }

  return (
    <main className="page pt-6">
      {/* "flex" lets a long group name get shorter, so it never makes the page wider. */}
      <div className="flex">
        <BackLink href={path} text={group.name} />
      </div>
      <h1 className="page-title mt-4">People</h1>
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
            title={member.id === myMemberId ? `You (${member.name})` : member.name}
            text={memberText(member)}
            isMe={member.id === myMemberId}
            joined={member.joined}
          >
            {memberButton(member)}
          </PersonRow>
        ))}
      </ul>

      {!isClosed && (
        <div className="mt-6">
          <AddSomeone path={path} onAdded={showMember} />
        </div>
      )}

      {iAmOwner && (
        <Link href={`${path}/settings`} className="text-link mt-6">
          Group settings
        </Link>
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
