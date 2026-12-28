import Link from "next/link";

// A link with an arrow. Without props it goes to the home page.
// `replace` means: the page we leave does not stay in the browser's history.
export default function BackLink({ href = "/", text = "Your groups", replace = false }) {
  return (
    <Link href={href} replace={replace} className="text-link min-w-0">
      <span aria-hidden="true" className="mr-2">
        ←
      </span>
      {/* A long group name stays on one line and ends with "...". */}
      <span className="truncate underline underline-offset-4">{text}</span>
    </Link>
  );
}
