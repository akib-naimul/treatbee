import SettleUp from "@/components/SettleUp";

export const metadata = {
  title: "Settle up | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default async function SettleUpPage({ params }) {
  const { groupId } = await params; // from the address: /groups/[groupId]/settle
  return <SettleUp key={groupId} groupId={groupId} />;
}
