"use client"; // this part runs in the browser

import { useId, useRef, useState } from "react";

// A button that asks a question before it does something.
// The browser's own <dialog> keeps the focus inside and closes with Escape.
// `openLabel` is for screen readers, when the text on the button is not enough.
// `onConfirm` does the work. If it fails, the error shows inside and the question stays open.
export default function ConfirmDialog({
  openText,
  openLabel,
  openClass,
  title,
  text,
  confirmText,
  onConfirm,
}) {
  const id = useId(); // connects the title and the text to the dialog for screen readers
  const openButton = useRef(null);
  const cancelButton = useRef(null);
  const dialog = useRef(null);
  const sending = useRef(false); // changes at once, so a double tap cannot send twice
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function open() {
    setError("");
    dialog.current.showModal();
    cancelButton.current.focus(); // so Enter does not say "yes" by mistake
  }

  async function confirm() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      await onConfirm();
      dialog.current?.close(); // it can be gone already, for example with its row
    } catch (problem) {
      setError(problem.message);
    }
    setBusy(false);
    sending.current = false;
  }

  return (
    <>
      <button
        ref={openButton}
        type="button"
        className={openClass}
        aria-label={openLabel}
        onClick={open}
      >
        {openText}
      </button>

      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-text`}
        // The height leaves space for the home bar of an iPhone. A longer text scrolls inside.
        className="m-auto max-h-[calc(100dvh-4.5rem)] w-[calc(100%-2rem)] max-w-[24rem] rounded-[14px] border-[1.5px] border-ink bg-ground p-6 text-ink backdrop:bg-ink/60"
        // Escape. While we wait for the server, stay open, so an error can be seen.
        onCancel={(event) => busy && event.preventDefault()}
        // Browsers do this by themselves, but Safari does not focus a button after a tap.
        onClose={() => openButton.current?.focus()}
      >
        <h2 id={`${id}-title`} className="font-display text-2xl font-bold wrap-anywhere">
          {title}
        </h2>
        <p id={`${id}-text`} className="mt-2 wrap-anywhere">
          {text}
        </p>
        {error && (
          <p role="alert" className="mt-4 font-bold text-owe wrap-anywhere">
            {error}
          </p>
        )}
        <button
          type="button"
          className="button button-main mt-6"
          onClick={confirm}
          disabled={busy}
        >
          {busy ? "One moment..." : confirmText}
        </button>
        <button
          ref={cancelButton}
          type="button"
          className="button button-second mt-3"
          onClick={() => dialog.current.close()}
          disabled={busy}
        >
          Cancel
        </button>
      </dialog>
    </>
  );
}
