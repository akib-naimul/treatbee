// Days are plain text like "2026-12-28", the same as on the server. No time and no time zone.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Today (0) or yesterday (-1) in the user's own time zone.
// toISOString() would give the day in London, so in Dhaka it is wrong until 6 in the morning.
export function dayText(daysFromToday = 0) {
  const day = new Date();
  day.setDate(day.getDate() + daysFromToday);
  const twoDigits = (number) => String(number).padStart(2, "0");
  return `${day.getFullYear()}-${twoDigits(day.getMonth() + 1)}-${twoDigits(day.getDate())}`;
}

// "today", "yesterday", "25 Dec", or "25 Dec 2025" for another year.
export function dayName(date) {
  if (date === dayText()) return "today";
  if (date === dayText(-1)) return "yesterday";
  const [year, month, day] = date.split("-");
  const thisYear = dayText().split("-")[0];
  return `${Number(day)} ${MONTHS[month - 1]}${year === thisYear ? "" : ` ${year}`}`;
}
