"use client"; // this part runs in the browser

import { useEffect, useState } from "react";

const messages = {
  loading: "Waking up the API...",
  ok: "API is working",
  error: "API is not working",
};

// The API sleeps on Render's free plan and needs about a minute to wake up.
const RETRY_DELAY = 5000; // wait 5 seconds between tries
const GIVE_UP_AFTER = 90000; // stop trying after 90 seconds

export default function ApiStatus() {
  const [status, setStatus] = useState("loading");

  // Ask the API when the page opens. If it fails, keep trying for a while.
  useEffect(() => {
    const startTime = Date.now();
    let timer;
    let removed = false; // becomes true when this component leaves the page

    function checkApi() {
      fetch("/api/health")
        .then((res) => {
          if (removed) return;
          if (res.ok) setStatus("ok"); // it works, so we do not try again
          else handleFail();
        })
        .catch(handleFail);
    }

    function handleFail() {
      if (removed) return;
      if (Date.now() - startTime >= GIVE_UP_AFTER) setStatus("error");
      else timer = setTimeout(checkApi, RETRY_DELAY);
    }

    checkApi();

    // Clean up: stop the waiting timer and ignore any late answer.
    return () => {
      removed = true;
      clearTimeout(timer);
    };
  }, []);

  return (
    <p role="status" className="mt-8 rounded-2xl bg-sun p-5 font-display text-2xl font-bold">
      {messages[status]}
    </p>
  );
}