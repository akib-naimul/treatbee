import Link from "next/link";

// Something that waits for my answer, on yellow.
// `label` is for screen readers, when the text on the button is not enough.
export default function AnswerBox({ text, href, linkText, label }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[18px] bg-sun p-5">
      <p className="min-w-0 flex-1 basis-48 text-lg leading-snug font-bold wrap-anywhere">{text}</p>
      <Link href={href} className="button button-main w-auto flex-auto" aria-label={label}>
        {linkText}
      </Link>
    </div>
  );
}
