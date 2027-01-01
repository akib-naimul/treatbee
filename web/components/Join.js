"use client"; // this part runs in the browser

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import LoadStatus from "@/components/LoadStatus";
import Logo from "@/components/Logo";
import PersonCircle from "@/components/PersonCircle";
import PersonRow from "@/components/PersonRow";
import WelcomeBack from "@/components/WelcomeBack";
import { api } from "@/lib/api";
import { prepareData } from "@/lib/nextPage";
import { clearPendingJoin, readPendingJoin, savePendingJoin } from "@/lib/pendingJoin";
import { useLoad } from "@/lib/useLoad";

const NOT_ON_LIST = "not-on-list"; // the value of the last radio button

// What a friend sees after opening an invite link.
export default function Join({ token }) {
  const router = useRouter();
  const path = `/join/${encodeURIComponent(token)}`;
  // Only fresh data, so the names do not move under my finger.
  const { data, error, tryAgain } = useLoad(path, { fresh: true });

  const myGroupId = data?.myGroupId;
  const linkIsDead = error?.code === "LINK_NOT_FOUND";
  const isClosed = data?.group.status === "closed";
  const leftAs = data?.leftAs; // the name I had, if I left this group

  useEffect(() => {
    // No name to pick here, so a saved choice is not needed any more.
    if (myGroupId || linkIsDead || isClosed || leftAs) clearPendingJoin();
    if (myGroupId) router.replace(`/groups/${myGroupId}`); // I am already in this group
  }, [myGroupId, linkIsDead, isClosed, leftAs, router]);

  // After joining.
  async function openGroup(groupPath) {
    router.prefetch(groupPath);
    await prepareData(groupPath);
    router.replace(groupPath);
  }

  if (linkIsDead) {
    return (
      <main className="page">
        <Logo />
        <h1 className="mt-8 font-display text-2xl font-bold">{error.message}</h1>
        <Link href="/" className="text-link mt-4">
          Go to the home page
        </Link>
      </main>
    );
  }

  if (!data || myGroupId) {
    return (
      <main className="page">
        <Logo />
        <div className="mt-8">
          {myGroupId ? (
            <p role="status">Opening the group...</p>
          ) : (
            <LoadStatus error={error} tryAgain={tryAgain} />
          )}
        </div>
      </main>
    );
  }

  const { group, startedBy, people } = data;

  return (
    <>
      <header className="bg-sun">
        <div className="page-width py-8">
          <Logo />
          <p className="mt-6">You&apos;re invited to</p>
          <h1 className="page-title wrap-anywhere">{group.name}</h1>
          <p className="mt-2 wrap-anywhere">
            {people.length === 1 ? "1 person" : `${people.length} people`}.{" "}
            {startedBy && `Started by ${startedBy}.`}
          </p>
        </div>
      </header>

      <main className="page pt-8">
        {isClosed && <ClosedGroup people={people} />}
        {!isClosed && leftAs && (
          <WelcomeBack
            token={token}
            name={leftAs}
            people={people}
            openGroup={openGroup}
            loadAgain={tryAgain}
          />
        )}
        {!isClosed && !leftAs && (
          <JoinForm
            token={token}
            path={path}
            people={people}
            openGroup={openGroup}
            loadAgain={tryAgain}
          />
        )}
      </main>
    </>
  );
}

function ClosedGroup({ people }) {
  return (
    <>
      <p className="font-bold">This group is closed, so nobody can join it now.</p>
      <h2 className="mt-8 font-display text-2xl font-bold">People</h2>
      <ul className="mt-2">
        {people.map(({ id, name, joined }) => (
          <PersonRow
            key={id}
            name={name}
            text={joined ? "Joined" : "Hasn't joined yet"}
            joined={joined}
          />
        ))}
      </ul>
    </>
  );
}

function JoinForm({ token, path, people, openGroup, loadAgain }) {
  const router = useRouter();
  // The choice from before the sign-in, or null.
  const [saved] = useState(() => readPendingJoin(token));
  const [picked, setPicked] = useState(saved?.memberId || (saved ? NOT_ON_LIST : ""));
  const [newName, setNewName] = useState(saved?.name || "");
  const [error, setError] = useState("");
  // "saved" (we send the saved choice by ourselves), "button" (the user tapped) or ""
  const [busy, setBusy] = useState(saved ? "saved" : "");
  const sending = useRef(false); // changes at once, so a double tap cannot send twice
  const errorText = useRef(null);

  const freePeople = people.filter((person) => !person.joined);
  const joinedPeople = people.filter((person) => person.joined);
  const pickedPerson = freePeople.find((person) => person.id === picked);
  const isNewPerson = freePeople.length === 0 || picked === NOT_ON_LIST;

  // What we send: a name from the list, a new name, or null if there is nothing yet.
  let choice = null;
  if (isNewPerson && newName.trim()) choice = { name: newName.trim() };
  if (!isNewPerson && pickedPerson) choice = { memberId: pickedPerson.id };

  // `from` is "saved" or "button", the same as in `busy`.
  function send(body, from) {
    if (sending.current) return;
    sending.current = true;
    api(path, { method: "POST", body })
      .then(({ groupId }) => openGroup(`/groups/${groupId}`)) // stay busy until it opens
      .catch((problem) => showProblem(problem, body, from));
  }

  function showProblem(problem, body, from) {
    const signedOut = problem.code === "NOT_SIGNED_IN";
    if (signedOut && from === "button") {
      savePendingJoin(token, body); // we use it when the user comes back
      router.push(`/sign-in?next=${encodeURIComponent(`/join/${token}`)}`);
      return;
    }

    sending.current = false;
    setBusy("");
    // A saved choice, but still signed out: the user came back without signing in. Only show
    // the page. If we opened the sign-in page again, the "back" button would never work.
    if (signedOut) return;

    setError(problem.message);
    if (problem.code === "NAME_JUST_TAKEN") setPicked("");
    // The group is not the same as on the screen any more, so get the new list.
    if (problem.status === 404 || problem.status === 409) loadAgain();
  }

  // When the page opens: send the saved choice once. Remove it first, so it is never sent again.
  const sendSaved = useEffectEvent(() => {
    if (!saved) return;
    clearPendingJoin();
    send(saved, "saved");
  });
  useEffect(() => sendSaved(), []);

  // The message is above the list, so on a long page we must scroll up to it.
  useEffect(() => {
    if (error) errorText.current.scrollIntoView({ block: "nearest" });
  }, [error]);

  function submit(event) {
    event.preventDefault(); // do not reload the page
    if (!choice || sending.current) return;
    setBusy("button");
    setError("");
    send(choice, "button");
  }

  if (busy === "saved") {
    const name = saved.name || people.find((person) => person.id === saved.memberId)?.name;
    return (
      <p role="status" className="font-bold wrap-anywhere">
        {name ? `Joining as ${name}...` : "Joining..."}
      </p>
    );
  }

  return (
    <form onSubmit={submit}>
      {error && (
        <p ref={errorText} role="alert" className="mb-6 scroll-mt-6 font-bold text-owe wrap-anywhere">
          {error}
        </p>
      )}

      {freePeople.length > 0 && (
        <fieldset className="min-w-0" aria-describedby="join-help" disabled={busy !== ""}>
          <legend className="font-display text-2xl font-bold">Which one is you?</legend>
          <p id="join-help">These names haven&apos;t joined yet.</p>
          <div className="mt-4 divide-y divide-line">
            {freePeople.map(({ id, name }) => (
              <ChoiceRow
                key={id}
                circle={name}
                label={name}
                checked={picked === id}
                onPick={() => setPicked(id)}
              />
            ))}
            <ChoiceRow
              circle="+"
              label="I'm not on the list"
              checked={picked === NOT_ON_LIST}
              onPick={() => setPicked(NOT_ON_LIST)}
            />
          </div>
        </fieldset>
      )}

      {freePeople.length === 0 && (
        <h2 className="font-display text-2xl font-bold">Type your name to join.</h2>
      )}
      {isNewPerson && (
        <div className="mt-4">
          <label htmlFor="your-name" className="font-bold">
            Your name
          </label>
          <input
            id="your-name"
            className="input mt-2"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            maxLength={40}
            autoComplete="name"
            autoCapitalize="words"
            readOnly={busy !== ""}
            required
          />
        </div>
      )}

      <p className="mt-6 wrap-anywhere">
        <span className="font-bold">Already here:</span>{" "}
        {joinedPeople.map((person) => person.name).join(", ")}
      </p>

      <button
        type="submit"
        // White while it is off, and ink when the user can tap it.
        className={`button mt-6 py-2 wrap-anywhere ${choice ? "button-main" : "button-second"}`}
        disabled={!choice || busy !== ""}
      >
        {busy && "Joining..."}
        {!busy && (isNewPerson || !pickedPerson ? "Join the group" : `Yes, I'm ${pickedPerson.name}`)}
      </button>
    </form>
  );
}

// One person to pick. The label is around everything, so the whole row can be tapped.
function ChoiceRow({ circle, label, checked, onPick }) {
  return (
    <label className="flex min-h-14 cursor-pointer items-center gap-3 py-2">
      <PersonCircle name={circle} />
      <span className="min-w-0 flex-1 leading-snug font-bold wrap-anywhere">{label}</span>
      <input
        type="radio"
        name="person"
        // The browser's own radio button is grey, so we draw one: a circle with a thick
        // border when it is picked.
        className="size-6 shrink-0 cursor-pointer appearance-none rounded-full border-[1.5px] border-ink bg-ground checked:border-[7px]"
        checked={checked}
        onChange={onPick}
      />
    </label>
  );
}
