import AddExpense from "@/components/AddExpense";

export const metadata = {
  title: "Add expense | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default async function AddExpensePage({ params }) {
  const { groupId } = await params; // from the address: /groups/[groupId]/add
  return <AddExpense key={groupId} groupId={groupId} />;
}
