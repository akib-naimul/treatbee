import People from "@/components/People";

export const metadata = {
  title: "People | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default async function PeoplePage({ params }) {
  const { groupId } = await params; // from the address: /groups/[groupId]/people
  return <People key={groupId} groupId={groupId} />;
}
