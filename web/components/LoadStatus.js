"use client"; // this part runs in the browser

import { useEffect, useState } from "react";

const SLOW_AFTER = 5000; // show the "waking up" text after 5 seconds

function Loading() {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER);
    return () => clearTimeout(timer);
  }, []);

  return (
    <p role="status">
      {slow ? "Waking up the server. This can take a minute." : "Loading..."}
    </p>
  );
}

// What a page shows before useLoad has the data.
export default function LoadStatus({ error, tryAgain }) {
  if (!error) return <Loading />;

  return (
    <div className="one-column">
      <p role="alert">{error.message}</p>
      <button type="button" className="button button-main mt-4" onClick={tryAgain}>
        Try again
      </button>
    </div>
  );
}
