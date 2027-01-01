"use client"; // this part runs in the browser

import { useRouter } from "next/navigation";
import { useState } from "react";
import BackLink from "@/components/BackLink";
import ExpenseForm from "@/components/ExpenseForm";
import ExpenseNotFound from "@/components/ExpenseNotFound";
import FormMessage from "@/components/FormMessage";
import GroupNotFound from "@/components/GroupNotFound";
import LoadStatus from "@/components/LoadStatus";
import { api } from "@/lib/api";
import { formOf } from "@/lib/expenseForm";
import { frozenText, peopleOfBill } from "@/lib/expenses";
import { prepareData } from "@/lib/nextPage";
import { useLoad } from "@/lib/useLoad";

// After these errors the form is too old. Somebody else changed the bill, or a person in the form is
// not in the group any more, for example after a merge.
const TOO_OLD = ["EDIT_CONFLICT", "PERSON_NOT_IN_GROUP", "PEOPLE_MERGED"];

// Why I cannot edit this bill. The keys are the error codes of the server.
const REASONS = {
  EXPENSE_NOT_FOUND: "This bill is deleted, so nobody can edit it.",
  GROUP_CLOSED: "This group is closed, so nobody can edit its bills.",
  NOT_ALLOWED:
    "Only the person who added or paid this bill, or who takes care of the group, can edit it.",
};

export default function EditExpense({ groupId, expenseId }) {
  const router = useRouter();
  const groupPath = `/groups/${encodeURIComponent(groupId)}`;
  const path = `${groupPath}/expenses/${encodeURIComponent(expenseId)}`;
  // Only fresh data, and no quiet refresh. We send the version that was there when the page opened,
  // so the server can see if somebody else changed the bill after that.
  const { data, error, tryAgain } = useLoad(path, { fresh: true });
  const [stopped, setStopped] = useState(null); // the error that ends this edit

  if (error?.code === "GROUP_NOT_FOUND") return <GroupNotFound />;
  if (error?.code === "EXPENSE_NOT_FOUND") return <ExpenseNotFound path={groupPath} />;

  async function save(bill) {
    router.prefetch(path); // the next page, but not its data: nothing is saved yet
    try {
      const { version } = data.expense;
      await api(path, { method: "PATCH", body: { version, ...bill } });
      await prepareData(path);
      router.replace(path);
    } catch (problem) {
      const isTheEnd =
        [...TOO_OLD, "PERSON_LEFT"].includes(problem.code) || problem.code in REASONS;
      if (!isTheEnd) throw problem; // the form shows it, and I can try again
      setStopped(problem);
    }
  }

  function content() {
    if (!data) return <LoadStatus error={error} tryAgain={tryAgain} />;

    if (TOO_OLD.includes(stopped?.code)) {
      return (
        <FormMessage
          message={stopped.message}
          text="Your changes are not saved."
          href={path}
          linkText="See the newest version"
        />
      );
    }

    // Somebody on this bill left. Maybe before I opened this page, or while I was typing.
    const frozen =
      stopped?.code === "PERSON_LEFT"
        ? stopped.message
        : frozenText(peopleOfBill(data.expense), "bill", data);
    if (frozen) return <FormMessage message={frozen} href={path} linkText="Go to the bill" />;

    const { group, members, expense } = data;
    let reason = stopped?.code;
    if (expense.deletedAt) reason = "EXPENSE_NOT_FOUND";
    else if (group.status === "closed") reason = "GROUP_CLOSED";
    else if (!expense.canEdit) reason = "NOT_ALLOWED";
    if (reason) {
      return <FormMessage message={REASONS[reason]} href={path} linkText="Go to the bill" />;
    }

    return (
      <ExpenseForm
        data={data}
        splitSeed={expense.splitSeed}
        firstForm={formOf(expense, members)}
        onSave={save}
      />
    );
  }

  return (
    <main className="page page-wide pt-6">
      <BackLink href={path} text="Back to the bill" />
      <h1 className="page-title mt-4">Edit expense</h1>
      <div className="mt-6">{content()}</div>
    </main>
  );
}
