import Link from "next/link";
import PersonCircle from "@/components/PersonCircle";

// One person in a list: the circle, the name and a small text below it.
// With `href` the whole row is a link. `children` is for something at the end of the row.
export default function PersonRow({ name, title = name, text, isMe, joined, href, children }) {
  const row = (
    <>
      <PersonCircle name={name} isMe={isMe} joined={joined} />
      <div className="min-w-0 flex-1">
        <p className="row-title leading-snug font-bold wrap-anywhere">{title}</p>
        <p className="text-sm">{text}</p>
      </div>
      {children}
    </>
  );
  if (!href) return <li className="flex items-center gap-3 py-2">{row}</li>;
  return (
    <li>
      <Link href={href} className="row-link flex items-center gap-3 py-2">
        {row}
      </Link>
    </li>
  );
}
