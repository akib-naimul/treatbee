import Link from "next/link";

export default function BackLink() {
  return (
    <Link href="/" className="text-link">
      <span aria-hidden="true" className="mr-2">
        ←
      </span>
      Your groups
    </Link>
  );
}
