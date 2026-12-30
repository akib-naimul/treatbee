import { useLayoutEffect, useRef, useState } from "react";

// Is this part of the page at least `rem` wide? (1rem is 16 pixels, or more if the user has
// bigger text.) Example: const [box, fits] = useFitsWidth(20); and then <div ref={box}>.
export function useFitsWidth(rem) {
  const box = useRef(null);
  const [fits, setFits] = useState(true);

  // useLayoutEffect runs before the browser paints, so nobody sees the wrong layout first.
  useLayoutEffect(() => {
    const element = box.current;

    function check() {
      const pixels = parseFloat(getComputedStyle(document.documentElement).fontSize); // of 1rem
      setFits(element.clientWidth >= rem * pixels);
    }

    check();
    const observer = new ResizeObserver(check); // for example when the phone is turned
    observer.observe(element);
    return () => observer.disconnect();
  }, [rem]);

  return [box, fits];
}
