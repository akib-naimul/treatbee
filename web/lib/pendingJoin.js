// Remembers which name a friend picked on the join page while they sign in.
// It stays only in this browser tab.
const KEY = "treatbee_pending_join";
const MAX_AGE = 30 * 60 * 1000; // 30 minutes

// Some browsers block sessionStorage. Then these functions do nothing, and the
// friend just picks the name again.

// `choice` is what we send to the server: { memberId } or { name }.
export function savePendingJoin(token, choice) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ token, choice, savedAt: Date.now() }));
    setTimeout(removeOldPendingJoin, MAX_AGE);
  } catch {}
}

export function clearPendingJoin() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {}
}

// Gives back the choice for this invite link, or null if there is nothing or it is too old.
export function readPendingJoin(token) {
  const saved = removeOldPendingJoin();
  return saved && saved.token === token ? saved.choice : null;
}

// Remove the saved choice if it is too old. If not, look again later and give it back.
export function removeOldPendingJoin() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY));
    if (!saved) return null;

    const age = Date.now() - saved.savedAt;
    if (age >= 0 && age < MAX_AGE) {
      setTimeout(removeOldPendingJoin, MAX_AGE - age);
      return saved;
    }
  } catch {}
  clearPendingJoin();
  return null;
}
