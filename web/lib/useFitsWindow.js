import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

const SPACE = 24; // the empty space above and below, in pixels. The same as "top-6".

// Is this part of the page small enough to stay on the screen while the user scrolls?
// Example: const [box, fits] = useFitsWindow(); and then <div ref={box}>.
// If it is higher than the window, it must scroll, or its last buttons could not be reached.
export function useFitsWindow() {
  const box = useRef(null);
  const [fits, setFits] = useState(false);

  useEffect(() => {
    const element = box.current;
    if (!element) return;

    function check() {
      const topBefore = element.getBoundingClientRect().top;
      // flushSync changes the page now, so we can measure it again on the next line.
      flushSync(() => setFits(element.offsetHeight + 2 * SPACE <= window.innerHeight));
      const moved = element.getBoundingClientRect().top - topBefore;
      // "Show all" can make this part too high, and then it jumps up to its real place.
      // If the mouse or the keyboard is in it, the user needs it, so scroll there too.
      if (moved < 0 && element.matches(":hover, :focus-within")) window.scrollBy(0, moved);
    }

    const observer = new ResizeObserver(check); // also runs once at the start
    observer.observe(element);
    window.addEventListener("resize", check);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", check);
    };
  }, []);

  return [box, fits];
}
