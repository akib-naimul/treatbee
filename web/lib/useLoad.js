"use client"; // this part runs in the browser

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

// The API sleeps on Render's free plan and needs about a minute to wake up.
const RETRY_DELAY = 5000; // wait 5 seconds between tries
const GIVE_UP_AFTER = 90000; // stop trying after 90 seconds
const REFRESH_EVERY = 20000; // with { refresh: true }: get fresh data every 20 seconds

// Trying again can help only if the server is asleep (0) or has a problem (500 and up).
// Not after 429 (too many requests): then the user must wait, as the message says.
const canTryAgain = (problem) => problem.status === 0 || problem.status >= 500;

// Load data from the API when the page opens. If it fails, keep trying for a while.
// Example: const { data, error, tryAgain } = useLoad("/groups");
// While it is loading, data and error are both null.
// With { refresh: true } it also loads again quietly every 20 seconds, and when the user
// comes back to the page. Quietly means: no loading text, and what is on the screen stays.
export function useLoad(path, { refresh = false } = {}) {
  const router = useRouter();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [round, setRound] = useState(0); // goes up when the user taps "Try again"
  const changes = useRef(0); // goes up when the page changes the data by itself

  useEffect(() => {
    let retryTimer;
    let refreshTimer;
    let refreshing = false; // true while a quiet request is running
    let stopped = false; // when true, we ignore late answers and do not try again

    function stop() {
      stopped = true;
      clearTimeout(retryTimer);
      clearTimeout(giveUpTimer);
      clearInterval(refreshTimer);
      document.removeEventListener("visibilitychange", refreshQuietly);
    }

    function showProblem(problem) {
      stop();
      if (problem.code === "NOT_SIGNED_IN") router.replace("/sign-in");
      else setError(problem);
    }

    function load() {
      api(path)
        .then((answer) => {
          if (stopped) return;
          clearTimeout(giveUpTimer);
          setData(answer);
          if (refresh) {
            refreshTimer = setInterval(refreshQuietly, REFRESH_EVERY);
            document.addEventListener("visibilitychange", refreshQuietly);
          }
        })
        .catch((problem) => {
          if (stopped) return;
          if (canTryAgain(problem)) {
            retryTimer = setTimeout(load, RETRY_DELAY);
            return;
          }
          showProblem(problem);
        });
    }

    function refreshQuietly() {
      // Only while the user can see the page, and only one request at a time.
      if (refreshing || document.hidden) return;
      refreshing = true;
      const changesBefore = changes.current;

      api(path)
        .then((answer) => {
          // If the page changed the data while we waited, this answer can be older. Ignore it.
          if (!stopped && changes.current === changesBefore) setData(answer);
        })
        .catch((problem) => {
          // Signed out, or not in the group any more. Other problems: just wait for the next time.
          const mustShow = problem.code === "NOT_SIGNED_IN" || problem.code === "GROUP_NOT_FOUND";
          if (!stopped && mustShow) showProblem(problem);
        })
        .finally(() => {
          refreshing = false;
        });
    }

    const giveUpTimer = setTimeout(() => {
      stop();
      setError({ code: "UNREACHABLE", message: "We could not reach Treatbee." });
    }, GIVE_UP_AFTER);

    load();
    return stop; // clean up when the component leaves the page
  }, [path, round, refresh, router]);

  // For the page: change the data after it saved something, like a new name.
  function changeData(newData) {
    changes.current += 1;
    setData(newData);
  }

  function tryAgain() {
    setError(null);
    setRound(round + 1); // this runs the effect above again
  }

  return { data, error, setData: changeData, tryAgain };
}

// For pages that need a signed-in user. /auth/me gives { user: null } when signed out.
export function useSignedInUser() {
  const router = useRouter();
  const { data, error, tryAgain } = useLoad("/auth/me");
  const signedOut = data !== null && !data.user;

  useEffect(() => {
    if (signedOut) router.replace("/sign-in");
  }, [signedOut, router]);

  return { user: data?.user, error, tryAgain };
}
