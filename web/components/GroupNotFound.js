import Link from "next/link";

// The group does not exist, or I am not in it (any more).
export default function GroupNotFound() {
  return (
    <main className="page">
      <h1 className="font-display text-2xl font-bold">We could not find this group.</h1>
      <Link href="/" className="text-link mt-4">
        Your groups
      </Link>
    </main>
  );
}
