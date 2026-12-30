"use client"; // this part runs in the browser

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import BackLink from "@/components/BackLink";
import LoadStatus from "@/components/LoadStatus";
import { addPath, openGroups } from "@/lib/addPath";
import { useLoad } from "@/lib/useLoad";

// The plus of the bottom bar, when I am in more than one open group: which one is the bill for?
export default function PickGroup() {
  const router = useRouter();
  const { data, error, tryAgain } = useLoad("/groups");
  const groups = data && openGroups(data.groups); // the last used one is the first one

  // With one group there is nothing to choose, and without a group I need one first.
  const mustChoose = !groups || groups.length > 1;
  const nextPath = addPath(data?.groups);
  useEffect(() => {
    if (!mustChoose) router.replace(nextPath);
  }, [mustChoose, nextPath, router]);

  return (
    <main className="page pt-6">
      <BackLink />
      <h1 className="page-title mt-4">Which group?</h1>
      <div className="mt-4">
        {groups && mustChoose ? (
          <ul role="list" className="divide-y-[1.5px] divide-ink">
            {groups.map((group) => (
              <li key={group.id}>
                <Link href={`/groups/${group.id}/add`} className="row-link block py-4">
                  <span className="row-title block font-display text-2xl leading-tight font-bold wrap-anywhere">
                    {group.name}
                  </span>
                  <span className="mt-1 block text-sm">
                    {group.memberCount === 1 ? "1 person" : `${group.memberCount} people`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <LoadStatus error={error} tryAgain={tryAgain} />
        )}
      </div>
    </main>
  );
}
