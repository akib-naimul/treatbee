import AllNumbers from "@/components/AllNumbers";

export const metadata = {
  title: "All numbers | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default async function AllNumbersPage({ params }) {
  const { groupId } = await params; // from the address: /groups/[groupId]/numbers
  return <AllNumbers key={groupId} groupId={groupId} />;
}
