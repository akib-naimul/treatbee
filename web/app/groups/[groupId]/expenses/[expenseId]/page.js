import Expense from "@/components/Expense";

export const metadata = {
  title: "Expense | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default async function ExpensePage({ params }) {
  const { groupId, expenseId } = await params; // from the address: /groups/[groupId]/expenses/[expenseId]
  return <Expense key={expenseId} groupId={groupId} expenseId={expenseId} />;
}
