import { headers } from "next/headers";
import Link from "next/link";
import SignInForm from "@/components/SignInForm";
import { isInAppBrowser } from "@/lib/inAppBrowser";

export const metadata = { title: "Sign in | Treatbee" };

export default async function SignInPage({ searchParams }) {
  const userAgent = (await headers()).get("user-agent"); // which browser is this?
  const { error } = await searchParams; // from ?error= in the address

  return (
    <main className="page">
      <SignInForm inApp={isInAppBrowser(userAgent)} errorCode={error} />

      <footer className="mt-10 text-sm">
        <p>We keep your name, email and photo. We never ask for card or bank details.</p>
        <Link href="/privacy" className="text-link">
          Privacy
        </Link>
      </footer>
    </main>
  );
}
