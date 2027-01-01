import Person from "@/components/Person";

export const metadata = {
  title: "Person | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

// The server builds this page only once for each person. See the layout of the group.
export const generateStaticParams = () => [{ memberId: "example" }];

export default async function PersonPage({ params }) {
  const { groupId, memberId } = await params; // from the address: /groups/[groupId]/people/[memberId]
  return <Person key={memberId} groupId={groupId} memberId={memberId} />;
}
