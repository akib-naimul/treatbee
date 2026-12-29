// Keeps a bill that is not saved yet, so a weak connection or a reload does not lose it.
// There is one draft for each group. It stays only on this phone.
const KEY = "treatbee_draft_"; // and the id of the group
const MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 7 days

// Some browsers block localStorage. Then these functions do nothing, and the page still works.

// `requestId` stays with the draft. So if the bill was saved and only the answer got lost,
// the server knows that it is the same bill.
export function saveDraft(groupId, { requestId, form }) {
  try {
    localStorage.setItem(KEY + groupId, JSON.stringify({ requestId, form, savedAt: Date.now() }));
  } catch {}
}

export function removeDraft(groupId) {
  try {
    localStorage.removeItem(KEY + groupId);
  } catch {}
}

// Gives back { requestId, form }, or null if there is no draft or it is too old.
export function readDraft(groupId) {
  removeOldDrafts();
  try {
    return JSON.parse(localStorage.getItem(KEY + groupId));
  } catch {
    return null;
  }
}

export function removeOldDrafts() {
  removeDrafts(isTooOld);
}

// After signing out, the next person on this phone must not see my bills.
export function removeAllDrafts() {
  removeDrafts(() => true);
}

function isTooOld(text) {
  try {
    const age = Date.now() - JSON.parse(text).savedAt;
    return !(age >= 0 && age < MAX_AGE);
  } catch {
    return true; // we cannot read it, so it is of no use
  }
}

function removeDrafts(mustGo) {
  try {
    const keys = Object.keys(localStorage).filter((key) => key.startsWith(KEY));
    for (const key of keys) {
      if (mustGo(localStorage.getItem(key))) localStorage.removeItem(key);
    }
  } catch {}
}
