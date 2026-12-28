import Group from "@/components/Group";

export const metadata = {
  title: "Group | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default async function GroupPage({ params }) {
  const { groupId } = await params; // from the address: /groups/[groupId]
  return <Group key={groupId} groupId={groupId} />; // a new group starts with a fresh page
}
