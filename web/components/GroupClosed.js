import Link from "next/link";

// For pages that do not work in a closed group. `path` is the page of the group.
export default function GroupClosed({ path, name }) {
  return (
    <main className="page">
      <h1 className="font-display text-2xl font-bold">This group is closed.</h1>
      <Link href={path} className="text-link mt-4 wrap-anywhere">
        Go to {name}
      </Link>
    </main>
  );
}
