"use client"; // this part runs in the browser

import { useRouter } from "next/navigation";
import { useState } from "react";
import { flushSync } from "react-dom";
import BackLink from "@/components/BackLink";
import ConfirmDialog from "@/components/ConfirmDialog";
import FieldProblem from "@/components/FieldProblem";
import GroupNotFound from "@/components/GroupNotFound";
import LoadStatus from "@/components/LoadStatus";
import Message from "@/components/Message";
import PillGroup from "@/components/PillGroup";
import { api } from "@/lib/api";
import { nameOf } from "@/lib/expenses";
import { prepareData } from "@/lib/nextPage";
import { balanceText, betweenText, canMerge, mergedText, titleOf } from "@/lib/people";
import { setSavedMessage } from "@/lib/savedMessage";
import { useLoad } from "@/lib/useLoad";

// One person is in the group twice: put both names together. Only for the owner.
export default function MergePeople({ groupId }) {
  const path = `/groups/${encodeURIComponent(groupId)}`;
  const router = useRouter();
  const { data: newest, error, setData, tryAgain } = useLoad(path, { refresh: true });
  const [message, setMessage] = useState({ text: "" }); // why it did not work
  // What was on the page when I said "Merge". The page stays like that: if the answer gets lost, one
  // of the two can be gone in the newest data, and a second try must still send the same.
  const [sent, setSent] = useState(null);
  const data = sent || newest;

  if (error?.code === "GROUP_NOT_FOUND") return <GroupNotFound />;

  if (!data) {
    return (
      <Page path={path}>
        <LoadStatus error={error} tryAgain={tryAgain} />
      </Page>
    );
  }

  if (!canMerge(data)) {
    return (
      <Page path={path} message={message}>
        <p className="wrap-anywhere">{whyNot(data)}</p>
      </Page>
    );
  }

  async function merge(keep, old) {
    setSent(data);
    try {
      const body = { keepId: keep.id, removeId: old.id };
      await api(`${path}/members/merge`, { method: "POST", body });
    } catch (problem) {
      // No answer: maybe it is saved, maybe not. The dialog stays open for a second try.
      if (problem.status === 0 || problem.status >= 500) throw problem;
      if (problem.status !== 409) {
        setSent(null);
        throw problem; // the dialog shows it
      }
      // Something changed just now, for example somebody left. Show the newest people.
      const newData = await api(path);
      flushSync(() => {
        setSent(null);
        setData(newData);
        setMessage({ text: problem.message });
      });
      return;
    }
    setSavedMessage(mergedText(old, keep));
    await prepareData(path);
    router.replace(`${path}/people`);
  }

  return (
    <Page path={path} message={message}>
      <p>Is one person in this group twice? Put both names together. All bills move to one name.</p>
      <MergeForm data={data} onChange={() => setSent(null)} onMerge={merge} />
    </Page>
  );
}

// Why nobody can be merged now.
function whyNot(data) {
  const { group, members, myMemberId } = data;
  if (group.ownerMemberId !== myMemberId) {
    return `Only ${nameOf(group.ownerMemberId, data)} can merge people.`;
  }
  if (group.status === "closed") return "This group is closed, so nobody can merge people now.";
  if (members.length === 1) return "You are alone in this group.";
  return `Everybody has joined, so there is nobody to merge. ${BOTH_JOINED_HELP}`;
}

const BOTH_JOINED_HELP =
  'Two people who both joined have two accounts, and Treatbee cannot know which one is right. Is it really one person? Then open the page of the wrong one in "People" and tap "Disconnect". After that you can merge the two.';

function Page({ path, message, children }) {
  return (
    <main className="page pt-6">
      <BackLink href={`${path}/people`} text="People" />
      <h1 className="page-title mt-4">Merge two people</h1>
      {message?.text && <Message message={message} />}
      <div className="mt-4">{children}</div>
    </main>
  );
}

// Pick two people, then the name that stays. `onChange` runs when I pick something else.
function MergeForm({ data, onChange, onMerge }) {
  const [pickedIds, setPickedIds] = useState([]);
  const [keepId, setKeepId] = useState("");
  const [tried, setTried] = useState(false); // after the first tap we show what is missing

  const { members } = data;
  const people = members.filter(({ id }) => pickedIds.includes(id)); // somebody can leave meanwhile
  const isPair = people.length === 2;
  const bothJoined = isPair && people.every((person) => person.joined);
  const keep = isPair && people.find(({ id }) => id === keepId);
  const old = keep && people.find(({ id }) => id !== keepId);

  function toggle(id) {
    onChange();
    setPickedIds(pickedIds.includes(id) ? pickedIds.filter((one) => one !== id) : [...pickedIds, id]);
  }

  // The button is always there. Without an answer it goes to the first open question.
  function showProblem() {
    setTried(true);
    document.getElementById(isPair ? `keep-${people[0].id}` : `merge-${members[0].id}`).focus();
  }

  const pickProblem = tried && !isPair ? "Please pick two people." : "";
  return (
    <>
      <fieldset className="mt-8 min-w-0">
        <legend className="font-bold">Which two are the same person?</legend>
        <ul className="mt-2">
          {members.map((member) => (
            <li key={member.id}>
              <label className="flex min-h-13 cursor-pointer items-center gap-3 py-1">
                <input
                  id={`merge-${member.id}`}
                  type="checkbox"
                  className="checkbox"
                  checked={pickedIds.includes(member.id)}
                  onChange={() => toggle(member.id)}
                  aria-describedby={pickProblem ? "merge-problem" : undefined}
                />
                <span className="min-w-0 flex-1">
                  <span className="block leading-snug font-bold wrap-anywhere">
                    {titleOf(member, data)}
                  </span>
                  <span className="block text-sm">
                    {member.joined ? "Joined" : "Hasn't joined yet"}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <FieldProblem id="merge" text={pickProblem} />
      </fieldset>

      {/* A screen reader says it when it changes. */}
      <div role="status" className="mt-4">
        {people.length === 1 && <p>Pick one more person.</p>}
        {people.length > 2 && <p>You picked {people.length} people. Please pick only two.</p>}
        {bothJoined && (
          <p className="rounded-[14px] border-[1.5px] border-ink px-5 py-3 wrap-anywhere">
            <span className="font-bold">
              {nameOf(people[0].id, data)} and {nameOf(people[1].id, data)} have both joined, so you
              cannot merge them.
            </span>{" "}
            {BOTH_JOINED_HELP}
          </p>
        )}
      </div>

      {isPair && !bothJoined && (
        <PillGroup
          field="keep"
          legend="Which name stays?"
          options={people.map(({ id, name }) => ({ id, label: name }))}
          picked={keep ? keepId : ""}
          onPick={(id) => {
            onChange();
            setKeepId(id);
          }}
          problem={tried && !keep ? "Please choose which name stays." : ""}
        />
      )}

      <div role="status">
        {keep && !bothJoined && <Preview keep={keep} old={old} data={data} />}
      </div>

      {!bothJoined && (
        <div className="mt-8">
          {keep ? (
            <ConfirmDialog
              openText="Merge"
              openClass="button button-main"
              title={`Merge ${old.name} into ${keep.name}?`}
              text={`All bills of ${old.name} move to ${keep.name}. You cannot undo this.`}
              confirmText="Merge"
              onConfirm={() => onMerge(keep, old)}
            />
          ) : (
            <button type="button" className="button button-main" onClick={showProblem}>
              Merge
            </button>
          )}
        </div>
      )}
    </>
  );
}

// The balance of both now, and the one after the merge.
function Preview({ keep, old, data }) {
  const balanceOf = ({ id }) => data.balances.find((row) => row.memberId === id).amount;
  const together = balanceOf(keep) + balanceOf(old);
  // If I am one of the two, I am the one who stays.
  const newId = old.id === data.myMemberId ? old.id : keep.id;
  const payments = betweenText(keep.id, old.id, data);

  return (
    <div className="mt-8 rounded-[18px] border-[1.5px] border-ink p-4 wrap-anywhere">
      <h2 className="font-display text-xl font-bold">Now</h2>
      <p className="mt-1">{balanceText(keep.id, balanceOf(keep), data)}</p>
      <p className="mt-1">{balanceText(old.id, balanceOf(old), data)}</p>
      <h2 className="mt-4 font-display text-xl font-bold">After this</h2>
      <p className="mt-1 font-bold">{balanceText(newId, together, data)}</p>
      <p className="mt-1">Nobody else&apos;s balance changes.</p>
      {payments && <p className="mt-4 font-bold">{payments}</p>}
    </div>
  );
}
