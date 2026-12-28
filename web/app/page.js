import Link from "next/link";
import Account from "@/components/Account";

export const metadata = { title: "Treatbee: split bills with friends" };

export default function Home() {
  return (
    <main className="page">
      <h1 className="page-title">Treatbee</h1>
      <p className="mt-2">Split bills with friends.</p>

      <div className="mt-8">
        <Account />
      </div>

      <footer className="mt-10 text-sm">
        <Link href="/privacy" className="text-link">
          Privacy
        </Link>
      </footer>
    </main>
  );
}
