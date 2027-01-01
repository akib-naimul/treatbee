import Link from "next/link";
import { useEffect, useRef } from "react";

// Shown in place of the form when saving is not possible any more. The only way is the button.
export default function FormMessage({ message, text, href, linkText }) {
  const link = useRef(null);
  useEffect(() => link.current.focus(), []); // the "Save" button is gone, so move the focus

  return (
    <div className="one-column">
      <p role="alert" className="font-bold wrap-anywhere">
        {message}
      </p>
      {text && <p className="mt-2">{text}</p>}
      <Link ref={link} href={href} replace className="button button-main mt-6">
        {linkText}
      </Link>
    </div>
  );
}
