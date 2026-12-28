import Invite from "@/components/Invite";

export const metadata = {
  title: "Invite people | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default async function InvitePage({ params, searchParams }) {
  const { groupId } = await params; // from the address: /groups/[groupId]/invite
  const query = await searchParams; // ?new=1 means: I just made this group
  return <Invite key={groupId} groupId={groupId} isNewGroup={query.new === "1"} />;
}
