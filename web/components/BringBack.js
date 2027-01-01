import { useRef, useState } from "react";
import { api } from "@/lib/api";

// The owner takes back a person who left and never joined. `path` is the path of the group.
// `onDone` runs after the server saved it.
export default function BringBack({ person, path, onDone }) {
  const sending = useRef(false); // changes at once, so a double tap cannot send twice
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function bringBack() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      await api(`${path}/members/${person.id}/bring-back`, { method: "POST" });
      await onDone();
    } catch (problem) {
      setError(problem.message);
    }
    setBusy(false);
    sending.current = false;
  }

  return (
    <div className="mb-2 pl-13">
      {error && (
        <p role="alert" className="mt-1 font-bold text-owe wrap-anywhere">
          {error}
        </p>
      )}
      <button
        type="button"
        className="text-link"
        aria-label={`Bring back ${person.name}`}
        onClick={bringBack}
      >
        {busy ? "One moment..." : "Bring back"}
      </button>
    </div>
  );
}
