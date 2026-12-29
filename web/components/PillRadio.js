// A real radio button that looks like a pill: ink with white text when it is picked.
// The radio is invisible and covers the whole pill, so taps and the keyboard work as usual.
export default function PillRadio({ id, name, label, checked, onPick, className = "", describedBy }) {
  return (
    <label
      className={`relative flex min-h-11 items-center justify-center border-[1.5px] border-ink py-2 text-center font-bold wrap-anywhere ${
        checked ? "bg-ink text-ground" : "bg-ground text-ink pointer-fine:hover:bg-sun"
      } ${className}`}
    >
      <input
        id={id}
        type="radio"
        name={name}
        className="absolute inset-0 cursor-pointer appearance-none rounded-[inherit]"
        checked={checked}
        onChange={onPick}
        aria-describedby={describedBy}
      />
      {label}
    </label>
  );
}
