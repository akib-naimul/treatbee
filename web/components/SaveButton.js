// The last button of a form, with the error of the last try above it.
// Never disabled: a tap shows what is missing, and a second tap while saving does nothing.
export default function SaveButton({ text = "Save", busyText = "Saving...", busy, error }) {
  return (
    <>
      {error && (
        <p role="alert" className="mt-6 font-bold text-owe wrap-anywhere">
          {error}
        </p>
      )}
      <button type="submit" className="button button-main mt-6 rounded-[1.75rem] py-3 wrap-anywhere">
        {busy ? busyText : text}
      </button>
    </>
  );
}
