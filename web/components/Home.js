"use client"; // this part runs in the browser

import Link from "next/link";
import { useEffect } from "react";
import LoadStatus from "@/components/LoadStatus";
import Logo from "@/components/Logo";
import { removeOldDrafts } from "@/lib/draft";
import { firstLetter } from "@/lib/names";
import { useLoad } from "@/lib/useLoad";

export default function Home() {
  const { data, error, tryAgain } = useLoad("/auth/me");

  // An unsaved bill must not stay on this phone for more than 7 days.
  useEffect(() => removeOldDrafts(), []);

  if (data?.user) return <SignedInHome user={data.user} />;

  // Signed out, or we do not know yet.
  return (
    <main className="page">
      <h1>
        <Logo />
      </h1>
      <p className="mt-3">Split bills with friends.</p>

      <div className="mt-8">
        {data ? (
          <Link href="/sign-in" className="button button-main">
            Sign in
          </Link>
        ) : (
          <LoadStatus error={error} tryAgain={tryAgain} />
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

function SignedInHome({ user }) {
  const { data, error, tryAgain } = useLoad("/groups");
  const isEmpty = data?.groups.length === 0;

  return (
    <>
      <header className="bg-sun">
        <div className="mx-auto flex max-w-[28rem] items-center justify-between px-6 py-5">
          <Logo />
          <Link
            href="/profile"
            aria-label="Your profile"
            className="flex size-11 items-center justify-center rounded-full bg-ink font-bold text-ground"
          >
            {firstLetter(user.name)}
          </Link>
        </div>
      </header>

      <main className="page pt-8">
        <div className="flex items-center justify-between gap-3">
          {/* A little smaller on very small phones, so both fit on one line. */}
          <h1 className="page-title text-[2rem] min-[375px]:text-[2.5rem]">Your groups</h1>
          {/* With no groups, there is a big button below instead. */}
          {!isEmpty && (
            <Link href="/groups/new" className="text-link shrink-0">
              New group
            </Link>
          )}
        </div>

        <div className="mt-4">
          {!data && <LoadStatus error={error} tryAgain={tryAgain} />}
          {isEmpty && (
            <>
              <p>No groups yet. Make one for your next outing.</p>
              <Link href="/groups/new" className="button button-main mt-6">
                New group
              </Link>
            </>
          )}
          {data && !isEmpty && <GroupList groups={data.groups} />}
        </div>
      </main>
    </>
  );
}

function GroupList({ groups }) {
  return (
    <ul className="divide-y-[1.5px] divide-ink">
      {groups.map((group) => (
        <li key={group.id}>
          <Link href={`/groups/${group.id}`} className="block py-4">
            <span className="block font-display text-2xl leading-tight font-bold wrap-anywhere">
              {group.name}
            </span>
            <span className="mt-1 block text-sm">
              {group.memberCount === 1 ? "1 person" : `${group.memberCount} people`}
              {group.status === "closed" && " · Closed"}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
