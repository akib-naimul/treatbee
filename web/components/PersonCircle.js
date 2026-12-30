import { firstLetter } from "@/lib/names";

// A circle with the first letter of a name.
// Yellow = me. Solid border = joined. Dashed border = has not joined yet.
// `big` is for a page about one person.
export default function PersonCircle({ name, isMe, joined, big = false }) {
  return (
    <span
      aria-hidden="true" // the full name is always next to it
      className={`flex shrink-0 items-center justify-center rounded-full border-[1.5px] border-ink font-bold ${
        big ? "size-16 text-2xl" : "size-10"
      } ${joined ? "border-solid" : "border-dashed"} ${isMe ? "bg-sun" : "bg-ground"}`}
    >
      {firstLetter(name)}
    </span>
  );
}
