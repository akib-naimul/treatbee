import PersonCircle from "@/components/PersonCircle";

// One person in a list: the circle, the name and a small text below it.
// `children` is for a button at the end of the row.
export default function PersonRow({ name, title = name, text, isMe, joined, children }) {
  return (
    <li className="flex items-center gap-3 py-2">
      <PersonCircle name={name} isMe={isMe} joined={joined} />
      <div className="min-w-0 flex-1">
        <p className="leading-snug font-bold wrap-anywhere">{title}</p>
        <p className="text-sm">{text}</p>
      </div>
      {children}
    </li>
  );
}
