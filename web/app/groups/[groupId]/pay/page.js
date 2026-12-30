import RecordPayment from "@/components/RecordPayment";

export const metadata = {
  title: "Record a payment | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default async function RecordPaymentPage({ params }) {
  const { groupId } = await params; // from the address: /groups/[groupId]/pay
  return <RecordPayment key={groupId} groupId={groupId} />;
}
