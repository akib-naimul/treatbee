"use client"; // this part runs in the browser

import { useState } from "react";

// Shown inside apps like Messenger, where Google sign-in does not work.
// `next` is the join page, or "". The other browser does not know the picked name,
// so the friend must start from the join page there.
export default function CopyLinkBox({ next }) {
  const [message, setMessage] = useState("");

  async function copyLink() {
    const link = window.location.origin + (next || "/sign-in");
    try {
      await navigator.clipboard.writeText(link);
      setMessage("Link copied.");
    } catch {
      // Some apps do not allow copying, so show the address.
      setMessage(`We could not copy it. Open this address in your browser: ${link}`);
    }
  }

  return (
    <section className="mt-10 rounded-[14px] border-[1.5px] border-ink p-5">
      <h2 className="font-display text-2xl font-bold">Want to use Google?</h2>
      <p className="mt-2">
        Google sign-in doesn&apos;t work inside this app. Open the menu at the top, choose your
        browser, and come back here.
      </p>
      <button type="button" className="button button-second mt-4" onClick={copyLink}>
        {next ? "Copy the invite link" : "Copy this page's link"}
      </button>
      <div role="status">{message && <p className="mt-3 wrap-anywhere">{message}</p>}</div>
    </section>
  );
}
