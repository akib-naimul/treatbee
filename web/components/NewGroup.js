"use client"; // this part runs in the browser

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import AddNameForm from "@/components/AddNameForm";
import BackLink from "@/components/BackLink";
import LoadStatus from "@/components/LoadStatus";
import PersonRow from "@/components/PersonRow";
import { api } from "@/lib/api";
import { checkName, splitNames } from "@/lib/names";
import { prepareData } from "@/lib/nextPage";
import { useSignedInUser } from "@/lib/useLoad";

export default function NewGroup() {
  const { user, error, tryAgain } = useSignedInUser();

  return (
    <main className="page pt-6">
      <BackLink />
      <h1 className="page-title mt-4">New group</h1>
      <div className="mt-6">
        {user ? <NewGroupForm user={user} /> : <LoadStatus error={error} tryAgain={tryAgain} />}
      </div>
    </main>
  );
}

function NewGroupForm({ user }) {
  const router = useRouter();
  const [groupName, setGroupName] = useState("");
  // An email code user has no real name yet, only the part of the email before @.
  const [myName, setMyName] = useState(user.name === user.email.split("@")[0] ? "" : user.name);
  const [people, setPeople] = useState([]); // the names in the list, without me
  const [typed, setTyped] = useState(""); // the text in the "Type a name" input
  const [nameError, setNameError] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  // One id for this group. Trying again sends the same one, so the group is never made twice.
  const [requestId] = useState(() => crypto.randomUUID());
  const sending = useRef(false); // changes at once, so a double tap cannot send twice
  const mainForm = useRef(null);
  const nameInput = useRef(null);

  // Move the typed names to the list. Gives back the new list, or null if a name is wrong.
  function addTypedNames() {
    const newPeople = [...people];
    const names = splitNames(typed);
    let problem = "";

    while (names.length > 0 && !problem) {
      problem = checkName(names[0], [myName.trim(), ...newPeople]);
      if (!problem) newPeople.push(names.shift());
    }

    setPeople(newPeople);
    setTyped(names.join(", ")); // empty, or the names that we could not add
    setNameError(problem);
    return problem ? null : newPeople;
  }

  async function createGroup() {
    if (sending.current) return;
    // The browser shows a message if the group name or my name is empty.
    if (!mainForm.current.reportValidity()) return;

    // A name that is still in the input is not lost.
    const allPeople = addTypedNames();
    if (!allPeople) {
      nameInput.current.focus(); // go to the name with the problem
      return;
    }

    sending.current = true;
    setBusy(true);
    setFormError("");
    try {
      const { group } = await api("/groups", {
        method: "POST",
        body: { requestId, name: groupName, myName, people: allPeople },
      });
      // The button stays off until the invite page opens.
      const path = `/groups/${group.id}`;
      router.prefetch(`${path}/invite?new=1`);
      await prepareData(path, `${path}/link`);
      router.replace(`${path}/invite?new=1`);
    } catch (problem) {
      setFormError(problem.message);
      setBusy(false);
      sending.current = false;
    }
  }

  return (
    <>
      {/* This form has no submit button, so Enter does nothing here. If not, Enter after the
          group name would make the group before anyone is added. */}
      <form ref={mainForm}>
        <label htmlFor="group-name" className="font-bold">
          What is it for?
        </label>
        <input
          id="group-name"
          className="input mt-2"
          value={groupName}
          onChange={(event) => setGroupName(event.target.value)}
          placeholder="Like: Cox's Bazar trip"
          maxLength={60}
          autoComplete="off"
          required
        />

        <label htmlFor="my-name" className="mt-6 block font-bold">
          Your name
        </label>
        <input
          id="my-name"
          className="input mt-2"
          value={myName}
          onChange={(event) => setMyName(event.target.value)}
          maxLength={40}
          autoComplete="name"
          required
        />
      </form>

      <div className="mt-6">
        <AddNameForm
          label="Who's in?"
          value={typed}
          onChange={setTyped}
          onAdd={addTypedNames}
          error={nameError}
          busy={false}
          inputRef={nameInput}
        />
      </div>

      <ul className="mt-4">
        <PersonRow name={myName.trim() || "You"} text="That's you" isMe joined />
        {people.map((name) => (
          <PersonRow key={name} name={name} text="Just a name for now">
            <button
              type="button"
              aria-label={`Remove ${name}`}
              className="button-round"
              onClick={() => setPeople(people.filter((other) => other !== name))}
            >
              <span aria-hidden="true">×</span>
            </button>
          </PersonRow>
        ))}
      </ul>

      <p className="mt-6">No phone number or email needed. They can join later.</p>
      {formError && (
        <p role="alert" className="mt-4 font-bold text-owe wrap-anywhere">
          {formError}
        </p>
      )}
      <button
        type="button"
        className="button button-main mt-4"
        onClick={createGroup}
        disabled={busy}
      >
        {busy ? "Creating..." : "Create group"}
      </button>
    </>
  );
}
