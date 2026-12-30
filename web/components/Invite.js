"use client"; // this part runs in the browser

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { Suspense, useState } from "react";
import BackLink from "@/components/BackLink";
import ConfirmDialog from "@/components/ConfirmDialog";
import GroupClosed from "@/components/GroupClosed";
import GroupNotFound from "@/components/GroupNotFound";
import LoadStatus from "@/components/LoadStatus";
import PersonRow from "@/components/PersonRow";
import { api } from "@/lib/api";
import { useInviteLink, useLoad } from "@/lib/useLoad";

export default function Invite({ groupId }) {
  // The page of the group and its address in the API are the same.
  const path = `/groups/${encodeURIComponent(groupId)}`;
  return (
    // Only the browser knows the part of the address after "?". Until then we show the loading text.
    <Suspense fallback={<Loading path={path} />}>
      <InvitePage path={path} />
    </Suspense>
  );
}

function Loading({ path, isNewGroup, error, tryAgain }) {
  return (
    <main className="page page-wide pt-6">
      <BackLink href={path} text="Back to the group" replace={isNewGroup} />
      <div className="mt-4">
        <LoadStatus error={error} tryAgain={tryAgain} />
      </div>
    </main>
  );
}

function InvitePage({ path }) {
  const isNewGroup = useSearchParams().get("new") === "1"; // I just made this group
  // Loads again quietly, because friends join while we look. The owner can also change the link.
  const groupLoad = useLoad(path, { refresh: true });
  const linkLoad = useInviteLink(path, groupLoad.data?.group.version);

  const error = groupLoad.error || linkLoad.error;
  if (error?.code === "GROUP_NOT_FOUND") return <GroupNotFound />;

  function tryAgain() {
    if (groupLoad.error) groupLoad.tryAgain();
    if (linkLoad.error) linkLoad.tryAgain();
  }

  if (!groupLoad.data || !linkLoad.data) {
    return <Loading path={path} isNewGroup={isNewGroup} error={error} tryAgain={tryAgain} />;
  }

  const { group, myMemberId, members } = groupLoad.data;
  const joinLink = `${window.location.origin}/join/${linkLoad.data.token}`;

  if (group.status === "closed") return <GroupClosed path={path} name={group.name} />;

  async function makeNewLink() {
    linkLoad.setData(await api(`${path}/link/reset`, { method: "POST" }));
  }

  return (
    <main className="page page-wide pt-6">
      <div className="flex items-center justify-between gap-6">
        <BackLink href={path} text={group.name} replace={isNewGroup} />
        {isNewGroup && (
          <Link href={path} replace className="text-link min-w-11 shrink-0 justify-end">
            Skip
          </Link>
        )}
      </div>
      <h1 className="page-title mt-4">Get everyone in</h1>

      <div className="columns-laptop">
        <div>
          <div className="mt-6 rounded-[14px] bg-sun p-3 text-center min-[375px]:p-5">
            <div className="mx-auto max-w-[17rem] overflow-hidden rounded-[14px] bg-ground">
              {/* marginSize is the empty border. A phone needs it to find the code. */}
              <QRCodeSVG
                value={joinLink}
                level="M"
                marginSize={4}
                fgColor="#11130F"
                bgColor="#FFFFFF"
                role="img"
                aria-label="QR code with the invite link"
                className="block h-auto w-full"
              />
            </div>
            <p className="mt-3 font-bold">Sitting together? Let them scan this.</p>
          </div>

          {/* With a new link this starts fresh, so "Link copied." is never about the old one. */}
          <ShareButtons key={joinLink} groupName={group.name} joinLink={joinLink} />

          <p className="mt-6">Anyone with this link can see the group and the names in it.</p>
          {myMemberId === group.ownerMemberId && (
            <ConfirmDialog
              openText="Make a new link"
              openClass="text-link mt-1"
              title="Make a new link?"
              text="The old link and QR code stop working at once. People who already joined stay."
              confirmText="Make a new link"
              onConfirm={makeNewLink}
            />
          )}
        </div>

        <div>
          <h2 className="mt-8 font-display text-2xl font-bold lg:mt-6">People</h2>
          <ul className="mt-2">
            {members.map((member) => (
              <PersonRow
                key={member.id}
                name={member.name}
                title={member.id === myMemberId ? `You (${member.name})` : member.name}
                text={member.joined ? "Joined" : "Hasn't joined yet"}
                isMe={member.id === myMemberId}
                joined={member.joined}
              />
            ))}
          </ul>
        </div>
      </div>
    </main>
  );
}

function ShareButtons({ groupName, joinLink }) {
  const [result, setResult] = useState(""); // "copied", "copy-failed", "share-failed" or ""
  const message = `Join "${groupName}" on Treatbee and pick your name:`;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(joinLink);
      setResult("copied");
    } catch {
      setResult("copy-failed"); // some apps do not allow copying
    }
  }

  async function openShareWindow() {
    setResult("");
    try {
      await navigator.share({ text: message, url: joinLink });
    } catch (problem) {
      // AbortError: the user closed the window. InvalidStateError: it is open already.
      if (problem.name === "AbortError" || problem.name === "InvalidStateError") return;
      setResult("share-failed");
    }
  }

  return (
    <div className="mt-6 space-y-3">
      <a
        href={`https://wa.me/?text=${encodeURIComponent(`${message} ${joinLink}`)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="button button-main"
      >
        Send link on WhatsApp
      </a>
      <button type="button" className="button button-second" onClick={copyLink}>
        Copy link
      </button>
      {/* We are in the browser here, because the data is loaded already. */}
      {navigator.share && (
        <button type="button" className="button button-second" onClick={openShareWindow}>
          Other apps
        </button>
      )}

      <div role="status">
        {result === "copied" && <p>Link copied.</p>}
        {result === "copy-failed" && <p>We could not copy it. Select this address:</p>}
        {result === "share-failed" && <p>That did not work. Select this address:</p>}
        {result.endsWith("failed") && (
          <p className="mt-2 font-bold select-all wrap-anywhere">{joinLink}</p>
        )}
      </div>
    </div>
  );
}
