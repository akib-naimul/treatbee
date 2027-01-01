import PersonCircle from "@/components/PersonCircle";
import { findPerson, nameOf } from "@/lib/expenses";

// Two circles with an arrow: who pays whom. A text next to it must say the same in words.
export default function PayCircles({ from, to, data }) {
  function circle(memberId) {
    const person = findPerson(memberId, data);
    const isMe = memberId === data.myMemberId;
    return (
      <PersonCircle
        name={person?.name || nameOf(memberId, data)}
        isMe={isMe}
        joined={person?.joined}
      />
    );
  }

  return (
    <div className="flex shrink-0 items-center gap-1">
      {circle(from)}
      <span aria-hidden="true">→</span>
      {circle(to)}
    </div>
  );
}
