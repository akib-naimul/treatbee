import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { addPage, EMPTY_LIST, findEnd, findGap } from "@/lib/activity";
import { api } from "@/lib/api";

const olderPath = (id) => `/activity?before=${id}`;

// The list of the page "Activity". `newest` is the answer of GET /activity. It changes with every
// quiet refresh. We add its lines to the list, so the older ones that I loaded stay.
export function useActivity(newest) {
  const [list, setList] = useState(() => addPage(EMPTY_LIST, newest));
  const [added, setAdded] = useState(newest); // the last answer that is in the list
  const [isLoading, setIsLoading] = useState(false);
  const [problem, setProblem] = useState("");

  if (newest !== added) {
    // React runs this function again at once, only one time for each answer.
    setAdded(newest);
    setList(addPage(list, newest));
  }

  const gap = findGap(list);
  useEffect(() => {
    if (!gap) return;
    let stopped = false;
    api(olderPath(gap))
      .then((page) => !stopped && setList((old) => addPage(old, page, gap)))
      .catch(() => {}); // `newest` changes again soon, and then we try again
    return () => {
      stopped = true;
    };
  }, [gap, newest]);

  // Load the next 30 lines. `onShown` gets the id of the first one, when it is on the page.
  const end = findEnd(list);
  async function showOlder(onShown) {
    if (isLoading) return;
    setIsLoading(true);
    setProblem("");
    try {
      const page = await api(olderPath(end));
      flushSync(() => {
        setList((old) => addPage(old, page, end));
        setIsLoading(false);
      });
      onShown(page.lines[0]?.id);
    } catch (error) {
      setProblem(error.message);
      setIsLoading(false);
    }
  }

  return { ...list, hasOlder: Boolean(end), showOlder, isLoading, problem };
}
