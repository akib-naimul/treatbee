import Payment from "@/components/Payment";

export const metadata = {
  title: "Payment | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default async function PaymentPage({ params }) {
  const { groupId, paymentId } = await params; // from the address: /groups/[groupId]/payments/[paymentId]
  return <Payment key={paymentId} groupId={groupId} paymentId={paymentId} />;
}
