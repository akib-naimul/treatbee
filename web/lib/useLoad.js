"use client"; // this part runs in the browser

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { lastAnswer } from "@/lib/answers";
import { api, isChanging, whenChanged } from "@/lib/api";

// The API sleeps on Render's free plan and needs about a minute to wake up.
const RETRY_DELAY = 5000; // wait 5 seconds between tries
const GIVE_UP_AFTER = 90000; // stop trying after 90 seconds
const FRESH_FOR = 10000; // an answer younger than 10 seconds is new enough, so do not ask again
const REFRESH_EVERY = 20000; // with { refresh: true }: get fresh data every 20 seconds
const IN_USE_FOR = 2 * 60 * 1000; // but only if somebody used the page in the last 2 minutes
const USES = ["touchstart", "click", "keydown", "scroll"]; // what counts as using the page

// Trying again can help only if the server is asleep (0) or has a problem (500 and up).
// Or if two people were merged while the server was reading: then the next answer is right.
// Not after 429 (too many requests): then the user must wait, as the message says.
const canTryAgain = (problem) =>
  problem.status === 0 || problem.status >= 500 || problem.code === "PEOPLE_MERGED";

// Load data from the API when the page opens. If it fails, keep trying for a while.
// Example: const { data, error, tryAgain } = useLoad("/groups");
// While it is loading, data and error are both null.
// If we remember an answer from the last 5 minutes, the page shows it at once and asks for fresh
// data quietly. Quietly means: no loading text, and what is on the screen stays.
// { fresh: true } never uses an old answer. For forms that are filled in from the data.
// { refresh: true } also asks again quietly every 20 seconds while somebody uses the page, and
// when the user comes back to it.
export function useLoad(path, { refresh = false, fresh = false } = {}) {
  const router = useRouter();
  const [data, setData] = useState(() => (fresh ? null : lastAnswer(path)?.data || null));
  const [error, setError] = useState(null);
  const [round, setRound] = useState(0); // goes up when the user taps "Try again"
  const askQuietly = useRef(() => {}); // for the page: ask for fresh data now

  useEffect(() => {
    let retryTimer;
    let giveUpTimer;
    let refreshTimer;
    let refreshing = false; // true while a quiet request is running
    let stopped = false; // when true, we ignore late answers and do not try again
    let lastUse = Date.now(); // opening the page is a use too

    function stop() {
      stopped = true;
      clearTimeout(retryTimer);
      clearTimeout(giveUpTimer);
      clearTimeout(refreshTimer);
      document.removeEventListener("visibilitychange", comeBack);
      USES.forEach((name) => window.removeEventListener(name, noticeUse, true));
    }

    function showProblem(problem) {
      stop();
      if (problem.code === "NOT_SIGNED_IN") router.replace("/sign-in");
      else setError(problem);
    }

    function show(answer) {
      setData(answer);
      // Something is being saved right now, for example I left the form before it was done.
      // This answer can be from before it, so ask again when it is saved.
      if (isChanging()) whenChanged(refreshQuietly);
    }

    // The first time, when there is nothing to show yet.
    function load() {
      api(path)
        .then((answer) => {
          if (stopped) return;
          clearTimeout(giveUpTimer);
          show(answer);
          startRefresh(0);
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
      if (stopped || refreshing || document.hidden) return;
      refreshing = true;

      api(path)
        .then((answer) => {
          if (!stopped) show(answer);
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

    // `age` is how old the data on the screen is. It must never be older than 20 seconds.
    function startRefresh(age) {
      if (!refresh) return;
      refreshTimer = setTimeout(refreshOnTime, Math.max(0, REFRESH_EVERY - age));
      document.addEventListener("visibilitychange", comeBack);
      // "true": we also hear it when a part of the page scrolls or keeps the event for itself.
      USES.forEach((name) => window.addEventListener(name, noticeUse, true));
    }

    function refreshOnTime() {
      refreshTimer = setTimeout(refreshOnTime, REFRESH_EVERY);
      if (Date.now() - lastUse < IN_USE_FOR) refreshQuietly();
    }

    // The user comes back from another tab or app.
    function comeBack() {
      if (document.hidden) return;
      lastUse = Date.now();
      refreshQuietly();
    }

    // The first touch after a long break gets fresh data at once.
    function noticeUse() {
      const wasAway = Date.now() - lastUse >= IN_USE_FOR;
      lastUse = Date.now();
      if (wasAway) refreshQuietly();
    }

    askQuietly.current = refreshQuietly;
    const last = fresh ? null : lastAnswer(path);
    if (last) {
      // It is on the screen already. The page only did not have it yet if it came just now.
      Promise.resolve().then(() => !stopped && show(last.data));
      const isNew = last.age < FRESH_FOR;
      startRefresh(isNew ? last.age : 0);
      if (!isNew) refreshQuietly();
    } else {
      giveUpTimer = setTimeout(() => {
        stop();
        setError({ code: "UNREACHABLE", message: "We could not reach Treatbee." });
      }, GIVE_UP_AFTER);
      load();
    }
    return stop; // clean up when the component leaves the page
  }, [path, round, refresh, fresh, router]);

  function tryAgain() {
    setError(null);
    setRound(round + 1); // this runs the effect above again
  }

  // setData is for the page: change the data after it saved something, like a new name.
  return { data, error, setData, tryAgain, askQuietly };
}

// The invite link. It changes only when the owner makes a new one, and then the version of the
// group changes too. So we ask once, and again only after a new version.
// `path` is the path of the group. `version` is undefined while the group is loading.
export function useInviteLink(path, version) {
  const link = useLoad(`${path}/link`);
  const { askQuietly } = link;
  const oldVersion = useRef(version);

  useEffect(() => {
    if (oldVersion.current && oldVersion.current !== version) askQuietly.current();
    oldVersion.current = version;
  }, [version, askQuietly]);

  return link;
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
