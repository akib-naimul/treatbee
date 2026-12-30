import { useEffect, useRef } from "react";

// A box that says what just happened. `message` is { text }: a new object is a new message.
// It gets the focus, so a screen reader reads it and the keyboard goes on from here.
export default function Message({ message }) {
  const box = useRef(null);
  useEffect(() => box.current.focus(), [message]);

  return (
    <p
      ref={box}
      tabIndex={-1}
      className="mt-4 rounded-[14px] border-[1.5px] border-ink px-5 py-3 font-bold wrap-anywhere"
    >
      {message.text}
    </p>
  );
}
