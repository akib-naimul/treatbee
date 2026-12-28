"use client"; // this part runs in the browser

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

// The API sleeps on Render's free plan and needs about a minute to wake up.
const RETRY_DELAY = 5000; // wait 5 seconds between tries
const GIVE_UP_AFTER = 90000; // stop trying after 90 seconds

// Shows who is signed in.
export default function Account() {
  const [status, setStatus] = useState("loading"); // "loading", "ready" or "failed"
  const [user, setUser] = useState(null);
  const [round, setRound] = useState(0); // goes up when the user taps "Try again"
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");

  // Ask the API who is signed in. If it fails, keep trying for a while.
  useEffect(() => {
    let retryTimer;
    let stopped = false; // when true, we ignore late answers and do not try again

    function stop() {
      stopped = true;
      clearTimeout(retryTimer);
      clearTimeout(giveUpTimer);
    }

    function loadUser() {
      api("/auth/me")
        .then((data) => {
          if (stopped) return;
          stop();
          setUser(data.user);
          setStatus("ready");
        })
        .catch(() => {
          if (!stopped) retryTimer = setTimeout(loadUser, RETRY_DELAY);
        });
    }

    const giveUpTimer = setTimeout(() => {
      stop();
      setStatus("failed");
    }, GIVE_UP_AFTER);

    loadUser();
    return stop; // clean up when this component leaves the page
  }, [round]);

  function tryAgain() {
    setStatus("loading");
    setRound(round + 1); // this runs the effect above again
  }

  async function signOut() {
    setSigningOut(true);
    setError("");
    try {
      await api("/auth/logout", { method: "POST" });
      setUser(null);
    } catch (problem) {
      setError(problem.message);
    }
    setSigningOut(false);
  }

  if (status === "loading") {
    return <p role="status">Waking up the server...</p>;
  }

  if (status === "failed") {
    return (
      <>
        <p role="alert">We could not reach Treatbee.</p>
        <button type="button" className="button button-main mt-4" onClick={tryAgain}>
          Try again
        </button>
      </>
    );
  }

  if (!user) {
    return (
      <Link href="/sign-in" className="button button-main">
        Sign in
      </Link>
    );
  }

  return (
    <>
      <p className="font-display text-2xl font-bold wrap-anywhere">Hi, {user.name}</p>
      <p className="mt-1 wrap-anywhere">{user.email}</p>
      {error && (
        <p role="alert" className="mt-4 font-bold text-owe">
          {error}
        </p>
      )}
      <button
        type="button"
        className="button button-second mt-6"
        onClick={signOut}
        disabled={signingOut}
      >
        {signingOut ? "Signing out..." : "Sign out"}
      </button>
    </>
  );
}
