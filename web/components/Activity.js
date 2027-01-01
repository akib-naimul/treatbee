"use client"; // this part runs in the browser

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import BackLink from "@/components/BackLink";
import BottomBar from "@/components/BottomBar";
import LoadStatus from "@/components/LoadStatus";
import NewsDot from "@/components/NewsDot";
import PersonCircle from "@/components/PersonCircle";
import { lineHref, lineText, newestTime, personOfLine, toBlocks } from "@/lib/activity";
import { addPath } from "@/lib/addPath";
import { clockText } from "@/lib/dates";
import { findMerged, findPerson, nameOf } from "@/lib/expenses";
import { isNews, readSeenTime, saveSeenTime } from "@/lib/seenTime";
import { useActivity } from "@/lib/useActivity";
import { useLoad } from "@/lib/useLoad";

// What happened in all my groups: who did what, and when.
export default function Activity() {
  const { data, error, tryAgain, askQuietly } = useLoad("/activity", { refresh: true });
  const { data: home } = useLoad("/groups"); // only for the plus

  // Always ask when the page opens. I come here because of the dot, so a remembered answer from
  // some seconds ago is not enough.
  useEffect(() => askQuietly.current(), [askQuietly]);

  return (
    <div className="page-with-bar">
      <main className="page pt-6">
        {/* On a laptop there is no bottom bar, so this is the way back. */}
        <div className="max-lg:hidden">
          <BackLink />
        </div>
        <h1 className="page-title lg:mt-4">Activity</h1>
        {data ? (
          <ActivityList newest={data} />
        ) : (
          <div className="mt-6">
            <LoadStatus error={error} tryAgain={tryAgain} />
          </div>
        )}
      </main>
      <BottomBar page="activity" plusHref={addPath(home?.groups)} />
    </div>
  );
}

// `newest` is the answer of GET /activity. It changes with every quiet refresh.
function ActivityList({ newest }) {
  const { lines, groups, hasOlder, showOlder, isLoading, problem } = useActivity(newest);
  const button = useRef(null);

  // What I saw before this visit. The first visit starts now, so nothing on the page is new.
  const [seenTime] = useState(() => readSeenTime() || newestTime(lines));
  const lastTime = newestTime(lines);
  useEffect(() => {
    if (lastTime) saveSeenTime(lastTime);
  }, [lastTime]);

  if (lines.length === 0) {
    return (
      <>
        <p className="mt-4">Nothing here yet.</p>
        <Link href="/groups/new" className="button button-main mt-6">
          New group
        </Link>
      </>
    );
  }

  // The keyboard goes on with the first new row, which is where the button was. Not if I went to
  // another link while it was loading. After the last lines the button is gone, and then the
  // focus is nowhere (on the body).
  function focusLine(id) {
    if (![button.current, document.body].includes(document.activeElement)) return;
    document.getElementById(`line-${id}`)?.focus({ preventScroll: true });
  }

  return (
    <>
      {toBlocks(lines).map((block) => (
        <section key={block.day} className="mt-6">
          <h2 className="font-display text-2xl font-bold">{block.day}</h2>
          {/* Safari forgets that this is a list when it has no dots, so we say it with role. */}
          <ul role="list" className="mt-2 divide-y divide-line">
            {block.lines.map((line) => {
              const group = groups[line.groupId];
              // Also what I did under a name that was merged into mine.
              const actorId = findMerged(line.actorMemberId, group)?.mergedInto || line.actorMemberId;
              const isMine = actorId === group.myMemberId;
              return (
                <ActivityRow
                  key={line.id}
                  line={line}
                  group={group}
                  href={lineHref(line, lines)}
                  isNew={!isMine && isNews(line.createdAt, seenTime)}
                />
              );
            })}
          </ul>
        </section>
      ))}

      {problem && (
        <p role="alert" className="mt-4 font-bold text-owe">
          {problem}
        </p>
      )}
      {hasOlder && (
        <button
          ref={button}
          type="button"
          className="text-link w-full border-t border-line"
          onClick={() => showOlder(focusLine)}
        >
          {isLoading ? "Loading..." : "Show older"}
        </button>
      )}
    </>
  );
}

// One line. The whole row is a link.
function ActivityRow({ line, group, href, isNew }) {
  const { id, createdAt } = line;
  const personId = personOfLine(line);
  const person = findPerson(personId, group);

  return (
    <li>
      <Link id={`line-${id}`} href={href} className="row-link flex items-start gap-3 py-3">
        <PersonCircle
          name={person?.name || nameOf(personId, group)}
          isMe={personId === group.myMemberId}
          joined={person?.joined}
        />
        <div className="min-w-0 flex-1">
          <p className="row-title leading-snug font-bold wrap-anywhere">{lineText(line, group)}</p>
          <p className="mt-1 text-sm wrap-anywhere">
            {group.name}, {clockText(createdAt)}
          </p>
        </div>
        {isNew && <NewsDot className="mt-1.5" />}
      </Link>
    </li>
  );
}
