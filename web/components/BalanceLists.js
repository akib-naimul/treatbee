import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import PersonCircle from "@/components/PersonCircle";
import { nameOf } from "@/lib/expenses";
import { formatTaka } from "@/lib/money";
import { useCountTo } from "@/lib/useCountTo";

const FIRST_ROWS = 5; // a longer list has a button to show the rest

// Who gets money back and who owes money. `data` is the answer of GET /groups/:id.
export default function BalanceLists({ data }) {
  const { balances, members, myMemberId } = data;
  const people = balances.map(({ memberId, amount }) => {
    const member = members.find(({ id }) => id === memberId); // not there if the person left
    return { id: memberId, amount, member, name: nameOf(memberId, data), isMe: memberId === myMemberId };
  });

  // The biggest amount first. With the same amount, sort() keeps the order of the members.
  const biggestFirst = (a, b) => Math.abs(b.amount) - Math.abs(a.amount);
  const getters = people.filter((person) => person.amount > 0).sort(biggestFirst);
  const owers = people.filter((person) => person.amount < 0).sort(biggestFirst);
  const square = people.filter((person) => person.amount === 0 && person.member);

  // The top of the page already says "All square", or "You are square" if it is only me.
  const isAllSquare = getters.length === 0;
  const isOnlyMe = square.length === 1 && square[0].isMe;
  const showSquare = square.length > 0 && !isAllSquare && !isOnlyMe;

  return (
    <>
      {/* On a tablet the boxes stand next to each other, if all names and amounts fit. */}
      <div className="md:max-lg:flex md:max-lg:flex-wrap md:max-lg:items-start md:max-lg:gap-x-4">
        {getters.length > 0 && <Box title="Gets money back" people={getters} color="text-get" />}
        {owers.length > 0 && <Box title="Owes money" people={owers} color="text-owe" />}
      </div>
      {showSquare && <p className="mt-4 wrap-anywhere">{squareText(square)}</p>}
    </>
  );
}

// "Tanvir is square", "Tanvir and Nusrat are square" or "Tanvir and 11 others are square"
function squareText(people) {
  const [first, second] = [...people.filter(({ isMe }) => isMe), ...people.filter(({ isMe }) => !isMe)];
  if (people.length === 1) return `${first.name} is square`;
  if (people.length === 2) return `${first.name} and ${second.name} are square`;
  return `${first.name} and ${people.length - 1} others are square`;
}

function Box({ title, people, color }) {
  const id = useId(); // connects the title to the list for screen readers
  const button = useRef(null);
  const [showAll, setShowAll] = useState(false);

  // The first 5, and always me.
  const shortList = people.filter((person, i) => i < FIRST_ROWS || person.isMe);
  const isLong = shortList.length < people.length;

  function toggle() {
    flushSync(() => setShowAll(!showAll)); // change the page now, so we can scroll after it
    // "Show less" makes the page shorter. Keep the button on the screen.
    if (showAll) button.current.scrollIntoView({ block: "nearest" });
  }

  return (
    // On a tablet: half of the line ("basis"), but not less than the text needs ("min-w-fit").
    // If the two do not fit like that, the second one goes below and both get the full width.
    <section className="mt-6 rounded-[18px] border-[1.5px] border-ink px-4 pt-4 pb-1 md:max-lg:min-w-fit md:max-lg:flex-1 md:max-lg:basis-[calc(50%-0.5rem)]">
      <h2 id={id} className="font-display text-xl leading-tight font-bold">
        {title}
      </h2>
      {/* Safari forgets that this is a list when it has no dots, so we say it with role. */}
      <ul role="list" aria-labelledby={id} className="divide-y divide-line">
        {(showAll ? people : shortList).map((person) => (
          <BalanceRow key={person.id} person={person} color={color} />
        ))}
      </ul>
      {isLong && (
        <button
          ref={button}
          type="button"
          className="text-link w-full border-t border-line"
          aria-expanded={showAll}
          onClick={toggle}
        >
          {showAll ? "Show less" : `Show all ${people.length}`}
        </button>
      )}
    </section>
  );
}

function BalanceRow({ person, color }) {
  const { name, member, isMe, amount } = person;
  const shown = useCountTo(Math.abs(amount)); // the title says if it is "gets" or "owes"

  return (
    <li className="flex min-h-14 items-center gap-3 py-2">
      <PersonCircle name={member?.name || name} isMe={isMe} joined={member?.joined} />
      {/* With a long name or a very big amount, the amount goes below the name. */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3">
        <p className="min-w-24 flex-1 leading-snug font-bold md:max-lg:min-w-0 wrap-anywhere">{name}</p>
        <p className={`ml-auto font-display text-[1.375rem] leading-tight font-bold ${color}`}>
          {formatTaka(shown)}
        </p>
      </div>
    </li>
  );
}
