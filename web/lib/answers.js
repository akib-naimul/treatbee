// The last answers of our API, one for each path. So a page that I saw a moment ago opens at once.
// They are only in the memory of this tab, never in localStorage: this is private money data.
// A reload forgets everything.
const KEEP_FOR = 5 * 60 * 1000; // an older answer is not used any more

const answers = new Map(); // path -> { data, time }

export function remember(path, data) {
  answers.set(path, { data, time: Date.now() });
}

// Gives back { data, age }, or null if there is no answer or it is too old. `age` is in milliseconds.
export function lastAnswer(path) {
  const last = answers.get(path);
  if (!last) return null;
  const age = Date.now() - last.time;
  // Below 0: somebody changed the clock of this phone, so we do not know the age.
  if (age >= 0 && age < KEEP_FOR) return { data: last.data, age };
  answers.delete(path);
  return null;
}

export function forgetAll() {
  answers.clear();
}

// Forget one group: "/groups/ID" and everything below it. Also the list of all my groups and
// "Activity", because this group is in them. `path` can be any path of the group.
export function forgetGroup(path) {
  const groupPath = path.split("/").slice(0, 3).join("/"); // "/groups/ID/link" -> "/groups/ID"
  for (const key of answers.keys()) {
    const hasAllGroups = key === "/groups" || key.startsWith("/activity");
    if (hasAllGroups || key === groupPath || key.startsWith(`${groupPath}/`)) answers.delete(key);
  }
}
