"use client"; // this part runs in the browser

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import BackLink from "@/components/BackLink";
import LoadStatus from "@/components/LoadStatus";
import { api } from "@/lib/api";
import { removeAllDrafts } from "@/lib/draft";
import { prepareData } from "@/lib/nextPage";
import { removeSeenTime } from "@/lib/seenTime";
import { useSignedInUser } from "@/lib/useLoad";

export default function Profile() {
  const router = useRouter();
  const { user, error, tryAgain } = useSignedInUser();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  async function signOut() {
    setSigningOut(true);
    setSignOutError("");
    try {
      await api("/auth/logout", { method: "POST" }); // this also forgets all answers
      removeAllDrafts(); // the next person on this phone must not see my bills
      removeSeenTime();
      await prepareData("/auth/me");
      router.replace("/"); // the button stays off until the home page opens
    } catch (problem) {
      setSignOutError(problem.message);
      setSigningOut(false);
    }
  }

  return (
    <main className="page pt-6">
      <BackLink />
      <h1 className="page-title mt-4">Your profile</h1>

      <div className="mt-6">
        {!user && <LoadStatus error={error} tryAgain={tryAgain} />}
        {user && (
          <>
            <p className="font-display text-2xl font-bold wrap-anywhere">{user.name}</p>
            <p className="mt-1 wrap-anywhere">{user.email}</p>
            {signOutError && (
              <p role="alert" className="mt-4 font-bold text-owe">
                {signOutError}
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
        )}
      </div>

      <footer className="mt-10 text-sm">
        <Link href="/privacy" className="text-link">
          Privacy
        </Link>
      </footer>
    </main>
  );
}
