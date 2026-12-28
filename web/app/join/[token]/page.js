import Join from "@/components/Join";

export const metadata = {
  title: "You're invited | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default async function JoinPage({ params }) {
  const { token } = await params; // from the address: /join/[token]
  return <Join key={token} token={token} />; // another link starts with a fresh page
}
