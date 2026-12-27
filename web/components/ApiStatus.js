"use client"; // this part runs in the browser

import { useEffect, useState } from "react";

const messages = {
  loading: "Waking up the API...",
  ok: "API is working",
  error: "API is not working",
};

export default function ApiStatus() {
  const [status, setStatus] = useState("loading");

  // Ask the API once, when the page opens.
  useEffect(() => {
    fetch("/api/health")
      .then((res) => setStatus(res.ok ? "ok" : "error"))
      .catch(() => setStatus("error"));
  }, []);

  return (
    <p role="status" className="mt-8 rounded-2xl bg-sun p-5 font-display text-2xl font-bold">
      {messages[status]}
    </p>
  );
}