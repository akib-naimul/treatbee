// Remembers that we sent a code, so a page reload does not lose the "Check your email" step.
// It stays only in this browser tab. We never save the code itself.
const KEY = "treatbee_pending_code";
const MAX_AGE = 10 * 60 * 1000; // 10 minutes, the same as the code

// Some browsers block sessionStorage. Then these functions do nothing, and the page still works.

export function savePendingCode(email, sentAt) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ email, sentAt }));
    setTimeout(readPendingCode, MAX_AGE); // reading it then removes it, because it is too old
  } catch {}
}

export function clearPendingCode() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {}
}

// Gives back { email, sentAt }, or null if there is nothing or it is too old.
export function readPendingCode() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY));
    if (!saved) return null;

    const age = Date.now() - saved.sentAt;
    if (age >= 0 && age < MAX_AGE) {
      setTimeout(readPendingCode, MAX_AGE - age); // look again when it is too old
      return saved;
    }
  } catch {}
  clearPendingCode();
  return null;
}
