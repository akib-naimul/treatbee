import { useRef, useState } from "react";
import { api } from "@/lib/api";

// The button that opens a closed group again. Only the owner sees it.
// `path` is the path of the group. `onOpened` runs after the server saved it.
export default function OpenAgain({ path, onOpened }) {
  const sending = useRef(false); // changes at once, so a double tap cannot send twice
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function openAgain() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      await api(path, { method: "PATCH", body: { status: "active" } });
      await onOpened();
    } catch (problem) {
      setError(problem.message);
    }
    setBusy(false);
    sending.current = false;
  }

  return (
    <>
      {error && (
        <p role="alert" className="mt-4 font-bold text-owe wrap-anywhere">
          {error}
        </p>
      )}
      <button type="button" className="button button-main mt-4" onClick={openAgain}>
        {busy ? "One moment..." : "Open this group again"}
      </button>
    </>
  );
}
