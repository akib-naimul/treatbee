// Bills can only be added to open groups. `groups` is the list from GET /groups.
export const openGroups = (groups) => groups.filter((group) => group.status === "active");

// Where the plus of the bottom bar goes on Home and on "Activity".
export function addPath(groups) {
  if (!groups) return "/add"; // the groups are still loading. That page does the same as here.
  const open = openGroups(groups);
  if (open.length === 0) return "/groups/new";
  return open.length === 1 ? `/groups/${open[0].id}/add` : "/add";
}
