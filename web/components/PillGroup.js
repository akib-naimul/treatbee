import FieldProblem from "@/components/FieldProblem";
import PillRadio from "@/components/PillRadio";

// A question with round buttons, like "Who paid?". `options` is [{ id, label }].
// `children` is for more fields that belong to the question.
export default function PillGroup({ field, legend, options, picked, onPick, problem, children }) {
  return (
    <fieldset className="mt-8 min-w-0">
      <legend className="font-bold">{legend}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map(({ id, label }) => (
          <PillRadio
            key={id}
            id={`${field}-${id}`}
            name={field}
            label={label}
            checked={picked === id}
            onPick={() => onPick(id)}
            className="max-w-full rounded-[1.375rem] px-5"
            describedBy={problem ? `${field}-problem` : undefined}
          />
        ))}
      </div>
      <FieldProblem id={field} text={problem} />
      {children}
    </fieldset>
  );
}
