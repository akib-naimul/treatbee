"use client"; // this part runs in the browser

// An input and a yellow "Add" button. It has its own <form>, so Enter adds the name.
// The page that uses it keeps the text and decides what "add" does.
export default function AddNameForm({ label, value, onChange, onAdd, error, busy, inputRef }) {
  function submit(event) {
    event.preventDefault(); // do not reload the page
    inputRef.current.focus(); // stay in the input, ready for the next name
    onAdd();
  }

  return (
    <form onSubmit={submit}>
      <label htmlFor="person" className="font-bold">
        {label}
      </label>
      {error && (
        <p id="person-error" role="alert" className="mt-2 font-bold text-owe wrap-anywhere">
          {error}
        </p>
      )}
      <div className="mt-2 flex gap-2">
        <input
          id="person"
          ref={inputRef}
          className="input min-w-0 flex-1"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Type a name"
          autoComplete="off"
          autoCapitalize="words"
          aria-describedby={error ? "person-error" : undefined}
          readOnly={busy}
        />
        <button type="submit" className="button button-add" disabled={busy}>
          {busy ? "Adding..." : "Add"}
        </button>
      </div>
    </form>
  );
}
