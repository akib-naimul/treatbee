import { nameOf } from "@/lib/expenses";
import { formatNumber, signedNumber } from "@/lib/money";
import { addUp } from "@/lib/numbers";
import { useFitsWidth } from "@/lib/useFitsWidth";

const COLUMNS = [
  { field: "spent", title: "Spent", write: formatNumber },
  { field: "share", title: "Share", write: formatNumber },
  { field: "settled", title: "Settled", write: signedNumber },
  { field: "now", title: "Now", write: signedNumber },
];

// How wide a number is on the screen, in rem. All digits get the space of the widest one, "0".
function widthOf(text) {
  const digits = text.replace(/\D/g, "").length;
  const small = text.replace(/[^,.]/g, "").length; // commas and the dot
  const signs = text.length - digits - small;
  return digits * 0.625 + small * 0.25 + signs * 0.5625;
}

// The table of "All numbers". `rows` comes from countNumbers.
//
// The four numbers of a person always stay together. They stand next to the name, or below it if
// there is not enough space. If even the four numbers alone are too wide, they stand two by two.
export default function NumbersTable({ rows, data }) {
  const total = addUp(rows);
  // Every column is as wide as its longest number, but never smaller than its title.
  const columns = COLUMNS.map((column) => {
    const widths = [...rows, total].map((row) => widthOf(column.write(row[column.field])));
    return { ...column, width: Math.max(3.25, ...widths) + 0.625 }; // and some space on the left
  });
  const [box, fits] = useFitsWidth(columns.reduce((sum, { width }) => sum + width, 0));

  return (
    <div ref={box} className="mt-6">
      <table role="table" aria-label="The numbers of each person" className="block">
        {/* Two by two, every number has its own title. Then only a screen reader needs the head. */}
        <Row as="thead" name="Name" scope="col" className={fits ? "text-sm" : "sr-only"}>
          {columns.map(({ field, title, width }) => (
            <th key={field} role="columnheader" scope="col" style={{ width: `${width}rem` }}>
              {title}
            </th>
          ))}
        </Row>
        {rows.map((row, i) => (
          <Row
            key={row.memberId}
            as="tbody"
            name={nameOf(row.memberId, data)}
            fits={fits}
            className={i === 0 ? "border-t-[1.5px] border-ink" : "border-t border-line"}
          >
            <Numbers row={row} columns={columns} fits={fits} />
          </Row>
        ))}
        <Row as="tfoot" name="Total" fits={fits} className="border-t-[1.5px] border-ink">
          <Numbers row={total} columns={columns} fits={fits} />
        </Row>
      </table>
    </div>
  );
}

// One person: a part of the table (`as`) with two lines, the name and the numbers. "flex-wrap" puts
// both on one line if they fit. CSS changes the shape of the table here, and then a browser can
// forget what it is. So we say it with role: together the two lines are one row.
function Row({ as: Part, name, scope = "rowgroup", fits = true, className, children }) {
  return (
    <Part role="row" className={`flex flex-wrap items-baseline gap-y-1 py-2.5 ${className}`}>
      <tr role="presentation" className="block min-w-0">
        <th
          role={scope === "col" ? "columnheader" : "rowheader"}
          scope={scope}
          className="block text-left leading-snug font-bold wrap-anywhere"
        >
          {name}
        </th>
      </tr>
      <tr
        role="presentation"
        className={fits ? "ml-auto flex text-right" : "grid w-full grid-cols-2 gap-x-4 gap-y-1"}
      >
        {children}
      </tr>
    </Part>
  );
}

function Numbers({ row, columns, fits }) {
  return columns.map(({ field, title, write, width }) => {
    const amount = row[field];
    let look = "font-medium";
    if (field === "now") {
      look = "font-bold";
      if (amount !== 0) look += amount > 0 ? " text-get" : " text-owe";
    }
    return (
      <td
        key={field}
        role="cell"
        className={`block font-display leading-snug whitespace-nowrap ${look}`}
        style={fits ? { width: `${width}rem` } : undefined}
      >
        {/* A screen reader does not need this title: it always reads the head of the table. */}
        <span
          aria-hidden="true"
          className={fits ? "hidden" : "block font-body text-sm font-normal text-ink"}
        >
          {title}
        </span>
        {write(amount)}
      </td>
    );
  });
}
