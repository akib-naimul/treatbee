import { useEffect, useRef, useState } from "react";

const DURATION = 600; // milliseconds

// A number that counts softly to its new value after a refresh. `target` is in poisha.
// At the end it is always exactly the target. Without motion it changes at once.
export function useCountTo(target) {
  const [shown, setShown] = useState(target);
  const now = useRef(target); // what is on the screen, also in the middle of counting

  useEffect(() => {
    const start = now.current;
    if (start === target) return;
    const noMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let startTime; // the time of the first picture
    let frame;

    // The browser calls this before it draws the next picture, about 60 times a second.
    function step(time) {
      startTime ??= time;
      const part = noMotion ? 1 : Math.min((time - startTime) / DURATION, 1); // from 0 to 1
      const soft = 1 - (1 - part) ** 3; // fast at the start, slow at the end
      const taka = Math.round((start + (target - start) * soft) / 100);
      now.current = part < 1 ? taka * 100 : target;
      setShown(now.current);
      if (part < 1) frame = requestAnimationFrame(step);
    }

    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame); // a newer number came, or the page is closed
  }, [target]);

  return shown;
}
