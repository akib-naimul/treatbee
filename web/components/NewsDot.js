// A small dot that means: here is something new. The word is for screen readers. The space keeps
// it apart from the word before it.
export default function NewsDot({ className = "" }) {
  return (
    <span className={`size-2.5 shrink-0 rounded-full bg-ink ${className}`}>
      <span className="sr-only"> New</span>
    </span>
  );
}
