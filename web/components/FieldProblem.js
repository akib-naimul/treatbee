// What to fix, next to a field. The input points to it with aria-describedby, so a screen
// reader reads it when the focus moves to the input.
export default function FieldProblem({ id, text }) {
  if (!text) return null;
  return (
    <p id={`${id}-problem`} className="mt-2 font-bold text-owe wrap-anywhere">
      {text}
    </p>
  );
}
