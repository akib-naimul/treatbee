import Expense from "@/components/Expense";

export const metadata = {
  title: "Expense | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

// The server builds this page only once for each bill. See the layout of the group.
export const generateStaticParams = () => [{ expenseId: "example" }];

export default async function ExpensePage({ params }) {
  const { groupId, expenseId } = await params; // from the address: /groups/[groupId]/expenses/[expenseId]
  return <Expense key={expenseId} groupId={groupId} expenseId={expenseId} />;
}
