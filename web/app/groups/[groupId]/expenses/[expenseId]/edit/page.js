import EditExpense from "@/components/EditExpense";

export const metadata = {
  title: "Edit expense | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

// The server builds this page only once for each bill. See the layout of the group.
export const generateStaticParams = () => [{ expenseId: "example" }];

export default async function EditExpensePage({ params }) {
  const { groupId, expenseId } = await params; // from the address: .../[expenseId]/edit
  return <EditExpense key={expenseId} groupId={groupId} expenseId={expenseId} />;
}
