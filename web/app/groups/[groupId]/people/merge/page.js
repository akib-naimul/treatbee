import MergePeople from "@/components/MergePeople";

export const metadata = {
  title: "Merge two people | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default async function MergePeoplePage({ params }) {
  const { groupId } = await params; // from the address: /groups/[groupId]/people/merge
  return <MergePeople key={groupId} groupId={groupId} />;
}
