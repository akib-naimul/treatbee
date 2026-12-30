import Join from "@/components/Join";

export const metadata = {
  title: "You're invited | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

// The page has no private data in it, so the server builds it only once for each link.
// "example": see the layout of the group.
export const generateStaticParams = () => [{ token: "example" }];

export default async function JoinPage({ params }) {
  const { token } = await params; // from the address: /join/[token]
  return <Join key={token} token={token} />; // another link starts with a fresh page
}
