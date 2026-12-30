import Link from "next/link";
import { useEffect, useRef } from "react";
import NewsDot from "@/components/NewsDot";

// The bar at the bottom of Home, a group and "Activity", below 1024px. Put it after the page,
// both in a <div className="page-with-bar">.
// `page` is "home", "activity" or nothing. `plusHref` is where the plus goes. Without it there is
// no plus, for example in a closed group.
// The heights are in px, so the bar does not take half of the screen when somebody uses big letters.
export default function BottomBar({ page, plusHref, hasNews = false }) {
  const bar = useRef(null);

  // Firefox does not scroll to a link that is half behind the bar when the keyboard goes to it.
  // So we do it. ":focus-visible" means: with the keyboard, not after a tap.
  useEffect(() => {
    const nav = bar.current; // when I leave the page, bar.current is empty before we stop listening
    function showFocus({ target }) {
      if (nav.contains(target) || !target.matches(":focus-visible")) return;
      target.scrollIntoView({ block: "nearest" });
    }
    document.addEventListener("focusin", showFocus);
    return () => document.removeEventListener("focusin", showFocus);
  }, []);

  return (
    <nav ref={bar} aria-label="Main" className="bottom-bar">
      <BarLink href="/" isHere={page === "home"}>
        Groups
      </BarLink>
      {plusHref ? (
        <Link
          href={plusHref}
          aria-label="Add expense"
          className="flex size-[56px] items-center justify-center rounded-full border-[1.5px] border-ink bg-ink text-sun pointer-fine:hover:bg-sun pointer-fine:hover:text-ink"
        >
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="size-[28px] fill-none stroke-current stroke-3 [stroke-linecap:round]"
          >
            <path d="M12 4v16M4 12h16" />
          </svg>
        </Link>
      ) : (
        <span className="size-[56px]" /> // the same height with and without the plus
      )}
      <BarLink href="/activity" isHere={page === "activity"}>
        Activity
        {hasNews && <NewsDot className="ml-1.5" />}
      </BarLink>
    </nav>
  );
}

// The page I am on is bold and has a line under it.
function BarLink({ href, isHere, children }) {
  return (
    <Link
      href={href}
      aria-current={isHere ? "page" : undefined}
      className={`flex min-h-[56px] items-center justify-center ${
        isHere ? "font-bold underline decoration-2 underline-offset-4" : ""
      }`}
    >
      {children}
    </Link>
  );
}
