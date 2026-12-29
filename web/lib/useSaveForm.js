import { useRef, useState } from "react";

// What every form does when the user taps "Save": show the problems, or send it once.
// `problems` is [{ field, text, focusId }] from top to bottom. `onSave` sends the form and
// opens the next page. If it fails, the error is in `saveError` and the user can try again.
export function useSaveForm(problems, onSave) {
  const [tried, setTried] = useState(false); // after the first "Save" we show what is missing
  const [saveError, setSaveError] = useState("");
  const [busy, setBusy] = useState(false);
  const sending = useRef(false); // changes at once, so a double tap cannot send twice

  const problemOf = (field) => (tried && problems.find((one) => one.field === field)?.text) || "";
  const isSending = () => sending.current;

  async function save(event) {
    event.preventDefault(); // do not reload the page
    if (sending.current) return;
    setTried(true);
    if (problems.length > 0) {
      document.getElementById(problems[0].focusId).focus(); // go to the first problem
      return;
    }

    sending.current = true;
    setBusy(true);
    setSaveError("");
    try {
      await onSave();
      // It worked. The button stays off until the next page opens.
    } catch (problem) {
      setSaveError(problem.message);
      setBusy(false);
      sending.current = false;
    }
  }

  return { problemOf, saveError, busy, isSending, save };
}
