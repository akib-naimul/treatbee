import RecordPayment from "@/components/RecordPayment";

export const metadata = {
  title: "Record a payment | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default async function RecordPaymentPage({ params, searchParams }) {
  const { groupId } = await params; // from the address: /groups/[groupId]/pay
  const query = await searchParams; // ?from=...&to=... says who paid whom
  const [from, to] = [String(query.from || ""), String(query.to || "")];
  // With other people the form starts fresh.
  return <RecordPayment key={groupId + from + to} groupId={groupId} from={from} to={to} />;
}
