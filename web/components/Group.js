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
import { timeText } from "@/lib/dates";
import { paidText, shareText, treatText } from "@/lib/expenses";
import { formatTaka } from "@/lib/money";
import { splitNames } from "@/lib/names";
import { useLoad } from "@/lib/useLoad";

export default function Group({ groupId }) {
  const path = `/groups/${encodeURIComponent(groupId)}`;
  const router = useRouter();
  const { data, error, setData, tryAgain } = useLoad(path, { refresh: true });
  const [leaving, setLeaving] = useState(false); // true while I give my name back

  // While I am leaving, "not found" is normal: I am not in the group any more.
  if (error?.code === "GROUP_NOT_FOUND" && !leaving) return <GroupNotFound />;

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

  // "Sadia paid, 25 Dec" or "Rafi paid, today · Rafi's treat"
  function billText(expense) {
    const treat = expense.splitType === "treat" ? ` · ${treatText(expense.payers, data)}` : "";
    return paidText(expense, data) + treat;
  }

  return (
    <main className="page pt-6">
      <BackLink />
      <h1 className="page-title mt-4 wrap-anywhere">{group.name}</h1>
      {!isClosed && (
        <div className="mt-6 space-y-3">
          <Link href={`${path}/add`} className="button button-main">
            Add expense
          </Link>
          <Link href={`${path}/invite`} className="button button-second">
            Invite people
          </Link>
        </div>
      )}

      <h2 className="mt-8 font-display text-2xl font-bold">What we spent</h2>
      {data.expenses.length === 0 ? (
        <p className="mt-2">{isClosed ? "No bills." : "No bills yet. Add the first one."}</p>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {data.expenses.map((expense) => (
            <BillRow
              key={expense.id}
              href={`${path}/expenses/${expense.id}`}
              expense={expense}
              text={billText(expense)}
              share={shareText(expense, data)}
            />
          ))}
        </ul>
      )}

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

      {data.deletedExpenses.length > 0 && (
        <>
          <h2 className="mt-8 font-display text-2xl font-bold">Deleted bills</h2>
          <ul className="mt-2 divide-y divide-line">
            {data.deletedExpenses.map((expense) => (
              <BillRow
                key={expense.id}
                href={`${path}/expenses/${expense.id}`}
                expense={expense}
                text={`Deleted ${timeText(expense.deletedAt)}`}
              />
            ))}
          </ul>
        </>
      )}
    </main>
  );
}

// One bill in a list. The whole row is a link to its page.
function BillRow({ href, expense, text, share }) {
  return (
    <li>
      <Link href={href} className="flex items-start justify-between gap-3 py-3">
        <div className="min-w-0 flex-1">
          <p className="leading-snug font-bold wrap-anywhere">{expense.title}</p>
          <p className="mt-1 text-sm wrap-anywhere">{text}</p>
        </div>
        <div className="max-w-1/2 shrink-0 text-right">
          <p className="font-display text-xl leading-snug font-bold">{formatTaka(expense.amount)}</p>
          {share && <p className="mt-1 text-sm">{share}</p>}
        </div>
      </Link>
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
