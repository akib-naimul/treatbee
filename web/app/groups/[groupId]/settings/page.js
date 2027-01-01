import GroupSettings from "@/components/GroupSettings";

export const metadata = {
  title: "Group settings | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default async function GroupSettingsPage({ params }) {
  const { groupId } = await params; // from the address: /groups/[groupId]/settings
  return <GroupSettings key={groupId} groupId={groupId} />;
}
