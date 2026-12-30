"use client"; // this part runs in the browser

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import CopyLinkBox from "@/components/CopyLinkBox";
import { api } from "@/lib/api";
import { prepareData } from "@/lib/nextPage";
import { clearPendingCode, readPendingCode, savePendingCode } from "@/lib/pendingCode";
import { removeOldPendingJoin } from "@/lib/pendingJoin";

// The server sends the user back with ?error= when Google sign-in did not work.
const googleErrors = {
  google_cancelled: "You stopped the Google sign-in.",
  use_email_code: "Please use the email code for this address.",
  google_failed: "Google sign-in did not work. Please try again or use the email code.",
};

const SLOW_AFTER = 5000; // show the "waking up" text after 5 seconds
const NEW_CODE_WAIT = 60000; // the server allows one code in 60 seconds

// `next` is the join page to go back to, or "".
export default function SignInForm({ inApp, errorCode, next }) {
  const router = useRouter();
  const nextPage = next || "/"; // where to go after signing in
  const [step, setStep] = useState("email"); // "email" or "code"
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  // hasOwn ignores every value that is not in our list.
  const [error, setError] = useState(
    Object.hasOwn(googleErrors, errorCode) ? googleErrors[errorCode] : "",
  );
  const [busy, setBusy] = useState(""); // "send", "verify" or "" (nothing is running)
  const [slow, setSlow] = useState(false);
  const [waitUntil, setWaitUntil] = useState(0); // when the user can ask for a new code
  const [now, setNow] = useState(0);

  const [toGoogle, setToGoogle] = useState(false); // true after a tap on "Continue with Google"

  const secondsLeft = Math.max(0, Math.ceil((waitUntil - now) / 1000));

  // If we sent a code and the page was reloaded, go back to the code step.
  useEffect(() => {
    const saved = readPendingCode();
    if (!saved) return;
    // The server cannot see sessionStorage, so we can read it only after the page opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEmail(saved.email);
    setStep("code");
    setNow(Date.now());
    setWaitUntil(saved.sentAt + NEW_CODE_WAIT);
  }, []);

  // The name picked on the join page must not stay in this tab for more than 30 minutes.
  useEffect(() => {
    removeOldPendingJoin();
  }, []);

  // Wake up the server early. If the user is already signed in, go to the next page.
  useEffect(() => {
    let removed = false; // becomes true when this component leaves the page
    api("/auth/me")
      .then(({ user }) => {
        if (!user || removed) return;
        clearPendingCode();
        router.replace(nextPage);
      })
      .catch(() => {}); // not a problem here: the user can still try to sign in
    return () => {
      removed = true;
    };
  }, [router, nextPage]);

  // The user came back from Google with the "back" button, and the browser kept this page as it was.
  useEffect(() => {
    const reset = () => setToGoogle(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  // Count down the seconds until a new code is allowed.
  useEffect(() => {
    if (!waitUntil) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= waitUntil) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [waitUntil]);

  // Run one request. Gives back true if it worked, and shows the error if not.
  async function run(name, path, body) {
    setBusy(name);
    setError("");
    const slowTimer = setTimeout(() => setSlow(true), SLOW_AFTER);
    try {
      await api(path, { method: "POST", body });
      return true;
    } catch (problem) {
      setError(problem.message);
      setBusy("");
      return false;
    } finally {
      clearTimeout(slowTimer);
      setSlow(false);
    }
  }

  async function sendCode(event) {
    event.preventDefault(); // do not reload the page
    if (!(await run("send", "/auth/code/send", { email }))) return;
    setBusy("");
    setCode("");
    setStep("code");
    const sentAt = Date.now();
    setNow(sentAt);
    setWaitUntil(sentAt + NEW_CODE_WAIT);
    savePendingCode(email, sentAt);
  }

  async function verifyCode(event) {
    event.preventDefault();
    router.prefetch(nextPage);
    if (!(await run("verify", "/auth/code/verify", { email, code }))) return;
    clearPendingCode();
    if (!next) await prepareData("/auth/me", "/groups"); // for the home page
    router.replace(nextPage); // the button stays off until the next page opens
  }

  function useOtherEmail() {
    clearPendingCode();
    setStep("email");
    setError("");
  }

  // The same two messages are used in both steps.
  const errorMessage = error && (
    <p role="alert" className="mt-6 font-bold text-owe">
      {error}
    </p>
  );
  const slowMessage = (
    <div role="status">
      {slow && <p className="mt-3">Waking up the server. This can take a minute.</p>}
    </div>
  );

  if (step === "code") {
    return (
      <>
        <h1 className="page-title">Check your email</h1>
        <p id="code-help" className="mt-2 wrap-anywhere">
          We sent a 6-digit code to {email}.
        </p>
        {errorMessage}

        <form onSubmit={verifyCode} className="mt-6">
          <label htmlFor="code" className="font-bold">
            6-digit code
          </label>
          <input
            id="code"
            className="input mt-2"
            value={code}
            // Keep only digits, so a code with spaces also works.
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            title="6 digits"
            aria-describedby="code-help"
            autoFocus
            required
          />
          <button type="submit" className="button button-main mt-4" disabled={busy !== ""}>
            {busy === "verify" ? "Signing in..." : "Sign in"}
          </button>
        </form>
        {slowMessage}

        <div className="mt-4 flex flex-col items-start">
          <button
            type="button"
            className="text-link"
            onClick={sendCode}
            disabled={busy !== "" || secondsLeft > 0}
          >
            {busy === "send" && "Sending..."}
            {busy !== "send" && "Send a new code"}
            {busy !== "send" && secondsLeft > 0 && ` (${secondsLeft} seconds)`}
          </button>
          <button
            type="button"
            className="text-link"
            onClick={useOtherEmail}
            disabled={busy !== ""}
          >
            Use a different email
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <h1 className="page-title">Sign in</h1>
      <p className="mt-2">
        {next ? "Last step: sign in to join the group." : "No password to remember."}
      </p>
      {errorMessage}

      {!inApp && (
        <>
          {/* A normal link, not a Next.js Link. Link can load the address before the click. */}
          <a
            href={`/api/auth/google${next && `?next=${encodeURIComponent(next)}`}`}
            className="button button-main mt-6"
            // With Ctrl, Cmd or Shift it opens in a new tab, and this page stays.
            onClick={(event) => setToGoogle(!(event.ctrlKey || event.metaKey || event.shiftKey))}
          >
            {toGoogle ? "One moment..." : "Continue with Google"}
          </a>
          <p className="mt-6 text-center">or</p>
        </>
      )}

      <form onSubmit={sendCode} className="mt-6">
        <label htmlFor="email" className="font-bold">
          Your email
        </label>
        <input
          id="email"
          type="email"
          className="input mt-2"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          autoComplete="email"
          required
        />
        <button
          type="submit"
          // Only one ink button on the screen: Google if we show it, or else this one.
          className={`button mt-4 ${inApp ? "button-main" : "button-second"}`}
          disabled={busy !== ""}
        >
          {busy === "send" ? "Sending..." : "Email me a code"}
        </button>
      </form>
      {slowMessage}

      {inApp && <CopyLinkBox next={next} />}
    </>
  );
}
