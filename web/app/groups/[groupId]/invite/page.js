import Invite from "@/components/Invite";

export const metadata = {
  title: "Invite people | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default async function InvitePage({ params }) {
  const { groupId } = await params; // from the address: /groups/[groupId]/invite
  return <Invite key={groupId} groupId={groupId} />;
}
