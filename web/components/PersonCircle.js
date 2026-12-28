import { firstLetter } from "@/lib/names";

// A circle with the first letter of a name.
// Yellow = me. Solid border = joined. Dashed border = has not joined yet.
export default function PersonCircle({ name, isMe, joined }) {
  return (
    <span
      aria-hidden="true" // the full name is always next to it
      className={`flex size-10 shrink-0 items-center justify-center rounded-full border-[1.5px] border-ink font-bold ${
        joined ? "border-solid" : "border-dashed"
      } ${isMe ? "bg-sun" : "bg-ground"}`}
    >
      {firstLetter(name)}
    </span>
  );
}
