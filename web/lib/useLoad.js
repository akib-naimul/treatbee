"use client"; // this part runs in the browser

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

// The API sleeps on Render's free plan and needs about a minute to wake up.
const RETRY_DELAY = 5000; // wait 5 seconds between tries
const GIVE_UP_AFTER = 90000; // stop trying after 90 seconds

// Trying again can help only if the server is asleep (0) or has a problem (500 and up).
const canTryAgain = (problem) => problem.status === 0 || problem.status >= 500;

// Load data from the API when the page opens. If it fails, keep trying for a while.
// Example: const { data, error, tryAgain } = useLoad("/groups");
// While it is loading, data and error are both null.
export function useLoad(path) {
  const router = useRouter();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [round, setRound] = useState(0); // goes up when the user taps "Try again"

  useEffect(() => {
    let retryTimer;
    let stopped = false; // when true, we ignore late answers and do not try again

    function stop() {
      stopped = true;
      clearTimeout(retryTimer);
      clearTimeout(giveUpTimer);
    }

    function load() {
      api(path)
        .then((answer) => {
          if (stopped) return;
          stop();
          setData(answer);
        })
        .catch((problem) => {
          if (stopped) return;
          if (canTryAgain(problem)) {
            retryTimer = setTimeout(load, RETRY_DELAY);
            return;
          }
          stop();
          if (problem.code === "NOT_SIGNED_IN") router.replace("/sign-in");
          else setError(problem);
        });
    }

    const giveUpTimer = setTimeout(() => {
      stop();
      setError({ code: "UNREACHABLE", message: "We could not reach Treatbee." });
    }, GIVE_UP_AFTER);

    load();
    return stop; // clean up when the component leaves the page
  }, [path, round, router]);

  function tryAgain() {
    setError(null);
    setRound(round + 1); // this runs the effect above again
  }

  return { data, error, setData, tryAgain };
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
