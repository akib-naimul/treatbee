import PersonCircle from "@/components/PersonCircle";
import { nameOf } from "@/lib/expenses";

// Two circles with an arrow: who pays whom. A text next to it must say the same in words.
export default function PayCircles({ from, to, data }) {
  function circle(memberId) {
    const member = data.members.find(({ id }) => id === memberId); // not there if the person left
    const isMe = memberId === data.myMemberId;
    return (
      <PersonCircle name={member?.name || nameOf(memberId, data)} isMe={isMe} joined={member?.joined} />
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
