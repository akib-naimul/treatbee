import Link from "next/link";

// This bill does not exist. `path` is the page of the group.
export default function ExpenseNotFound({ path }) {
  return (
    <main className="page">
      <h1 className="font-display text-2xl font-bold">We could not find this bill.</h1>
      <Link href={path} className="text-link mt-4">
        Go to the group
      </Link>
    </main>
  );
}
