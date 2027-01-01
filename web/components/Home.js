"use client"; // this part runs in the browser

import Link from "next/link";
import { useEffect, useState } from "react";
import BottomBar from "@/components/BottomBar";
import LoadStatus from "@/components/LoadStatus";
import Logo from "@/components/Logo";
import Message from "@/components/Message";
import NewsDot from "@/components/NewsDot";
import { addPath, openGroups } from "@/lib/addPath";
import { lastAnswer } from "@/lib/answers";
import { api } from "@/lib/api";
import { momentDay } from "@/lib/dates";
import { removeOldDrafts } from "@/lib/draft";
import { formatTaka } from "@/lib/money";
import { firstLetter } from "@/lib/names";
import { getSavedMessage, setSavedMessage } from "@/lib/savedMessage";
import { isNews } from "@/lib/seenTime";
import { useLoad } from "@/lib/useLoad";

export default function Home() {
  const { data, error, tryAgain } = useLoad("/auth/me");

  // The first time: ask for the groups at the same moment as for the user, not after it.
  // SignedInHome uses this answer. It fails if I am signed out, and then nobody needs it.
  useEffect(() => {
    if (!lastAnswer("/auth/me")) api("/groups").catch(() => {});
  }, []);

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
  // Fresh numbers when I come back to the page.
  const { data, error, tryAgain } = useLoad("/groups", { refresh: true });
  const isEmpty = data?.groups.length === 0;
  const open = openGroups(data?.groups || []);
  const closed = data?.groups.filter((group) => group.status === "closed") || [];
  const hasNews = isNews(data?.lastNewsAt); // somebody did something after my last visit there

  // "You left Cox's Bazar trip." from the page where I left it. Show it only once.
  const [message] = useState(() => ({ text: getSavedMessage() }));
  useEffect(() => setSavedMessage(""), []);

  return (
    <div className="page-with-bar">
      <header className="bg-sun">
        <div className="page-width page-wide flex items-center justify-between py-5">
          <Logo />
          <div className="flex items-center gap-6">
            {/* On smaller screens this link is in the bottom bar. */}
            <Link href="/activity" className="text-link max-lg:hidden">
              Activity
              {hasNews && <NewsDot className="ml-1.5" />}
            </Link>
            <Link
              href="/profile"
              aria-label="Your profile"
              className="flex size-11 items-center justify-center rounded-full bg-ink font-bold text-ground pointer-fine:hover:bg-ground pointer-fine:hover:text-ink"
            >
              {firstLetter(user.name)}
            </Link>
          </div>
        </div>
        {data && !isEmpty && (
          <div className="page-width page-wide grid grid-cols-2 gap-4 pb-6 lg:gap-x-16">
            <BigTotal label="You get" amount={data.youGet} />
            <BigTotal label="You owe" amount={data.youOwe} />
          </div>
        )}
      </header>

      <main className="page page-wide pt-8">
        {message.text && (
          <div className="-mt-4 mb-6">
            <Message message={message} />
          </div>
        )}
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
            <div className="one-column">
              <p>No groups yet. Make one for your next outing.</p>
              <Link href="/groups/new" className="button button-main mt-6">
                New group
              </Link>
            </div>
          )}
          {open.length > 0 && <GroupList groups={open} />}
          {closed.length > 0 && (
            <>
              {open.length === 0 && <p>No open groups.</p>}
              <h2 className="mt-8 font-display text-2xl font-bold">Closed groups</h2>
              <div className="mt-2">
                <GroupList groups={closed} />
              </div>
            </>
          )}
        </div>
      </main>

      <BottomBar page="home" plusHref={addPath(data?.groups)} hasNews={hasNews} />
    </div>
  );
}

// "You get" or "You owe" from all groups together. The two are never mixed.
function BigTotal({ label, amount }) {
  const text = formatTaka(amount);
  // Long amounts get smaller. 1cqw is 1% of the width of this box ("@container").
  const size = `min(2.75rem, ${150 / text.length}cqw)`;
  return (
    <div className="@container">
      <p className="font-bold">{label}</p>
      <p className="font-display leading-tight font-extrabold" style={{ fontSize: size }}>
        {text}
      </p>
    </div>
  );
}

function GroupList({ groups }) {
  return (
    // On a laptop there are two groups next to each other, so there the lines are different:
    // above each group, but not above the first two.
    <ul className="columns-laptop divide-y-[1.5px] divide-ink lg:items-stretch lg:divide-y-0">
      {groups.map((group) => (
        <li key={group.id} className="border-ink lg:nth-[n+3]:border-t-[1.5px]">
          <Link
            href={`/groups/${group.id}`}
            className="row-link flex items-start justify-between gap-4 py-4"
          >
            <span className="min-w-0 flex-1">
              <span className="row-title block font-display text-2xl leading-tight font-bold wrap-anywhere">
                {group.name}
              </span>
              <span className="mt-1 block text-sm">
                {group.memberCount === 1 ? "1 person" : `${group.memberCount} people`}
                {group.lastBillAt && `, last added ${momentDay(group.lastBillAt)}`}
              </span>
              {group.toConfirm > 0 && (
                <span className="mt-2 inline-block rounded-full bg-sun px-3 py-1 text-sm font-bold">
                  {group.toConfirm} {group.toConfirm === 1 ? "payment" : "payments"} to confirm
                </span>
              )}
            </span>
            {group.lastBillAt && <GroupBalance group={group} />}
          </Link>
        </li>
      ))}
    </ul>
  );
}

// My balance in one group, at the end of its row.
function GroupBalance({ group }) {
  const amount = group.myBalance;
  // Not "All square" if I still have to answer. The yellow text says that already.
  if (amount === 0 && group.toConfirm > 0) return null;
  if (amount === 0) return <span className="shrink-0 pt-1 font-bold">All square</span>;
  return (
    <span className={`max-w-1/2 shrink-0 text-right ${amount > 0 ? "text-get" : "text-owe"}`}>
      <span className="block text-sm font-bold">{amount > 0 ? "You get" : "You owe"}</span>{" "}
      <span className="block font-display text-xl leading-tight font-bold">
        {formatTaka(Math.abs(amount))}
      </span>
    </span>
  );
}
