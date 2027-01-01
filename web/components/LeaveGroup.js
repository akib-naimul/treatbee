import Link from "next/link";
import { useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import PillGroup from "@/components/PillGroup";
import { findNewOwners, whyStay } from "@/lib/people";

// "Leave this group" for myself, or "Remove from this group" for the owner. If it is not possible
// now, there is no button, but the reason. `onLeave` gets the id of the new owner, or undefined.
export default function LeaveGroup({ person, data, path, onLeave }) {
  const isMe = person.id === data.myMemberId;
  const title = isMe ? "Leave this group" : "Remove from this group";
  const reason = whyStay(person, data);

  return (
    <section className="mt-10">
      <h2 className="font-display text-2xl font-bold">{title}</h2>
      {reason ? (
        <>
          <p className="mt-2 wrap-anywhere">{reason.text}</p>
          {reason.page && (
            <Link href={`${path}/${reason.page}`} className="text-link mt-2">
              {reason.linkText}
            </Link>
          )}
        </>
      ) : person.id === data.group.ownerMemberId ? (
        <OwnerLeaves data={data} onLeave={onLeave} />
      ) : (
        <div className="mt-4">
          <ConfirmDialog
            openText={title}
            openClass="button button-second"
            title={isMe ? `Leave "${data.group.name}"?` : `Remove ${person.name}?`}
            text={isMe ? MY_TEXT : removeText(person)}
            confirmText={isMe ? "Leave" : "Remove"}
            onConfirm={() => onLeave()}
          />
        </div>
      )}
    </section>
  );
}

const MY_TEXT =
  "You cannot open this group any more. Your name stays in its old bills. With the invite link you can come back.";

function removeText({ name, joined }) {
  if (!joined) return "The name stays in the old bills. You can bring it back later.";
  return `${name} can no longer open this group. The name stays in the old bills. With the old invite link, ${name} can come back. If you do not want that, make a new link.`;
}

// The owner first picks who takes care of the group after that.
function OwnerLeaves({ data, onLeave }) {
  const [picked, setPicked] = useState("");
  const [tried, setTried] = useState(false); // after the first tap we show what is missing
  const people = findNewOwners(data);
  const newOwner = people.find(({ id }) => id === picked); // not there if this person just left

  function showProblem() {
    setTried(true);
    document.getElementById(`new-owner-${people[0].id}`).focus();
  }

  return (
    <>
      <div className="-mt-4 mb-6">
        <PillGroup
          field="new-owner"
          legend="Who takes care of the group after you?"
          options={people.map(({ id, name }) => ({ id, label: name }))}
          picked={newOwner ? picked : ""}
          onPick={setPicked}
          problem={tried && !newOwner ? "Please choose a person first." : ""}
        />
      </div>
      {newOwner ? (
        <ConfirmDialog
          openText="Leave this group"
          openClass="button button-second"
          title={`Leave "${data.group.name}"?`}
          text={`${newOwner.name} takes care of the group then. ${MY_TEXT}`}
          confirmText="Leave"
          onConfirm={() => onLeave(newOwner.id)}
        />
      ) : (
        <button type="button" className="button button-second" onClick={showProblem}>
          Leave this group
        </button>
      )}
    </>
  );
}
