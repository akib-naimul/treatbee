const mongoose = require("mongoose");
const { z } = require("zod");
const { getMembers } = require("../services/groups");
const { findGroupByToken, joinGroup } = require("../services/join");
const { findUserByToken } = require("../services/sessions");
const { COOKIE_NAME } = require("../lib/sessionCookie");
const { myName, sendInputError } = require("../lib/input");
const { toPublicMember } = require("../lib/publicMember");

const PICK_ONE = "Please pick your name from the list, or type a new name.";

// { memberId } for a name from the list, or { name } for a new person. Never both.
const joinInput = z
  .object(
    {
      memberId: z.string(PICK_ONE).refine(mongoose.isValidObjectId, PICK_ONE).optional(),
      name: myName.optional(),
    },
    PICK_ONE,
  )
  .refine(({ memberId, name }) => (memberId === undefined) !== (name === undefined), PICK_ONE);

// What a friend sees after opening the link. No sign-in needed, so we pick the
// fields one by one: no group id, userId, email or token.
async function getJoin(req, res) {
  const group = await findGroupByToken(req.params.token);
  const members = await getMembers(group._id);
  const owner = members.find((member) => member._id.equals(group.ownerMemberId));

  // Signed in and already in the group? Then the page can open the group.
  const user = await findUserByToken(req.cookies[COOKIE_NAME]);
  const isMember = user !== null && members.some((member) => user._id.equals(member.userId));

  res.json({
    group: { name: group.name, status: group.status },
    startedBy: owner.name,
    people: members.map(toPublicMember),
    myGroupId: isMember ? group.id : null,
  });
}

async function postJoin(req, res) {
  const input = joinInput.safeParse(req.body);
  if (!input.success) return sendInputError(res, input);

  const member = await joinGroup(req.user, req.params.token, input.data);
  res.json({ groupId: member.groupId, memberId: member.id });
}

module.exports = { getJoin, postJoin };
