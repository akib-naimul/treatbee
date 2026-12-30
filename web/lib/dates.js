// Days are plain text like "2026-12-28", the same as on the server. No time and no time zone.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const twoDigits = (number) => String(number).padStart(2, "0");

// A Date to "2026-12-28", in the user's own time zone.
// toISOString() would give the day in London, so in Dhaka it is wrong until 6 in the morning.
const toDayText = (day) =>
  `${day.getFullYear()}-${twoDigits(day.getMonth() + 1)}-${twoDigits(day.getDate())}`;

// Today (0) or yesterday (-1).
export function dayText(daysFromToday = 0) {
  const day = new Date();
  day.setDate(day.getDate() + daysFromToday);
  return toDayText(day);
}

// "today", "yesterday" or "25 Dec"
export function dayName(date) {
  if (date === dayText()) return "today";
  if (date === dayText(-1)) return "yesterday";
  return shortDate(date);
}

// "25 Dec", or "25 Dec 2025" for another year.
export function shortDate(date) {
  const [year, month, day] = date.split("-");
  const thisYear = dayText().split("-")[0];
  return `${Number(day)} ${MONTHS[month - 1]}${year === thisYear ? "" : ` ${year}`}`;
}

// The day of a moment from the server, on this phone: "today", "yesterday" or "25 Dec".
export const momentDay = (moment) => dayName(toDayText(new Date(moment)));

// The time of a moment, in the time of this phone: "9:52 pm".
// `moment` is the time from the server, like "2026-12-25T15:52:00.000Z".
export function clockText(moment) {
  const time = new Date(moment);
  const hours = time.getHours();
  return `${hours % 12 || 12}:${twoDigits(time.getMinutes())} ${hours < 12 ? "am" : "pm"}`;
}

// The same with the day: "25 Dec, 9:52 pm".
export const timeText = (moment) =>
  `${shortDate(toDayText(new Date(moment)))}, ${clockText(moment)}`;
