// The time of the newest line that I saw on the page "Activity". Newer lines from other people are
// new. It stays only on this phone, and it is only a time: no names and no money data.
// It is the text from the server, like "2026-12-25T15:52:00.000Z". So a later time is also a
// "bigger" text, and we can compare two of them with >.
const KEY = "treatbee_seen";

// Some browsers block localStorage. Then these functions do nothing, and nothing is ever new.

// Gives back the time, or null before the first visit.
export function readSeenTime() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function saveSeenTime(time) {
  if (time <= readSeenTime()) return; // another tab saw something newer
  try {
    localStorage.setItem(KEY, time);
  } catch {}
}

// After signing out, the next person on this phone starts from the beginning.
export function removeSeenTime() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

// Is this time newer than what I saw? Before the first visit nothing is new.
export function isNews(time, seenTime = readSeenTime()) {
  return Boolean(time && seenTime && time > seenTime);
}
