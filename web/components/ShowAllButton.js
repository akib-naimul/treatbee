import { useRef } from "react";
import { flushSync } from "react-dom";

// The button below a long list: "Show all 12" or "Show less".
export default function ShowAllButton({ count, showAll, onChange }) {
  const button = useRef(null);

  function toggle() {
    flushSync(() => onChange(!showAll)); // change the page now, so we can scroll after it
    // "Show less" makes the page shorter. Keep the button on the screen.
    if (showAll) button.current.scrollIntoView({ block: "nearest" });
  }

  return (
    <button
      ref={button}
      type="button"
      className="text-link w-full border-t border-line"
      aria-expanded={showAll}
      onClick={toggle}
    >
      {showAll ? "Show less" : `Show all ${count}`}
    </button>
  );
}
