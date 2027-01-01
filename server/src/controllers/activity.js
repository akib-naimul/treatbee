const { z } = require("zod");
const { getMyActivity } = require("../services/activity");
const { sendInputError } = require("../lib/input");
const { toPublicActivity } = require("../lib/publicActivity");
const { toPublicMember, toPublicMerged } = require("../lib/publicMember");

// `before` is the id of the oldest line that the page has already.
const listInput = z.object({
  before: z
    .string("Please send a valid id.")
    .regex(/^[0-9a-f]{24}$/i, "Please send a valid id.")
    .optional(),
});

// The history of all my groups, newest first, 30 lines at a time.
async function listActivity(req, res) {
  const input = listInput.safeParse(req.query);
  if (!input.success) return sendInputError(res, input);

  const { lines, groups, hasMore } = await getMyActivity(req.user, input.data.before);
  res.json({
    lines: lines.map(toPublicActivity),
    // The names for the sentences. Only of the groups in these lines.
    groups: groups.map(({ group, me, members }) => ({
      id: group.id,
      name: group.name,
      myMemberId: me.id,
      members: members.filter((member) => member.status !== "merged").map(toPublicMember),
      mergedMembers: members.filter((member) => member.status === "merged").map(toPublicMerged),
    })),
    hasMore,
  });
}

module.exports = { listActivity };
