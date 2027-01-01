import { useRouter } from "next/navigation";
import { useState } from "react";
import FieldProblem from "@/components/FieldProblem";
import SaveButton from "@/components/SaveButton";
import { api } from "@/lib/api";
import { checkName } from "@/lib/names";
import { useSaveForm } from "@/lib/useSaveForm";

// The join page for somebody who left this group: `name` is the name from before. If another
// person has it now, we ask for a new one. `openGroup` opens the group, `loadAgain` the page.
export default function WelcomeBack({ token, name, people, openGroup, loadAgain }) {
  const router = useRouter();
  const [newName, setNewName] = useState("");
  const names = people.map((person) => person.name);
  // The server can also say it: somebody took the name after this page was loaded.
  const [serverSaysTaken, setServerSaysTaken] = useState(false);
  const isTaken = serverSaysTaken || checkName(name, names) !== "";

  const text = newName.trim() ? checkName(newName.trim(), names) : "Please enter a name.";
  const problems = isTaken && text ? [{ field: "name", text, focusId: "new-name" }] : [];
  const { problemOf, saveError, busy, isSending, save } = useSaveForm(problems, send);
  const problem = problemOf("name");

  async function send() {
    const body = isTaken ? { comeBack: true, name: newName } : { comeBack: true };
    try {
      const { groupId } = await api(`/join/${encodeURIComponent(token)}`, { method: "POST", body });
      await openGroup(`/groups/${groupId}`);
    } catch (problem) {
      if (problem.code === "NOT_SIGNED_IN") {
        router.push(`/sign-in?next=${encodeURIComponent(`/join/${token}`)}`);
      }
      if (problem.code === "NAME_TAKEN") setServerSaysTaken(true);
      // The group is not the same as on the screen any more, so load the page again.
      if (problem.status === 404 || problem.status === 409) loadAgain();
      throw problem; // the form shows it
    }
  }

  return (
    <form onSubmit={save} noValidate>
      <h2 className="font-display text-2xl font-bold">Welcome back!</h2>
      <p className="mt-2 wrap-anywhere">
        You were here as {name}. {!isTaken && "All your old bills are still there."}
      </p>
      {isTaken && (
        <>
          <p className="mt-2 wrap-anywhere">
            Another person is called {name} now, so please take a new name. All your old bills are
            still there.
          </p>
          <label htmlFor="new-name" className="mt-6 block font-bold">
            Your new name
          </label>
          <input
            id="new-name"
            className="input mt-2"
            value={newName}
            onChange={(event) => !isSending() && setNewName(event.target.value)}
            maxLength={40}
            autoComplete="name"
            autoCapitalize="words"
            aria-describedby={problem ? "new-name-problem" : undefined}
          />
          <FieldProblem id="new-name" text={problem} />
        </>
      )}
      <SaveButton
        text={isTaken ? "Join again" : `Join again as ${name}`}
        busyText="Joining..."
        busy={busy}
        error={saveError}
      />
    </form>
  );
}
