const mongoose = require("mongoose");
const { z } = require("zod");
const { getAllMembers } = require("../services/groups");
const { findGroupByToken, joinGroup } = require("../services/join");
const { findUserByToken } = require("../services/sessions");
const { COOKIE_NAME } = require("../lib/sessionCookie");
const { myName, sendInputError } = require("../lib/input");
const { toPublicMember } = require("../lib/publicMember");

const PICK_ONE = "Please pick your name from the list, or type a new name.";

// { memberId } for a name from the list, or { name } for a new person. Never both. Who left this
// group before sends { comeBack: true }, and also { name } if the old name is taken now.
const joinInput = z
  .object(
    {
      memberId: z.string(PICK_ONE).refine(mongoose.isValidObjectId, PICK_ONE).optional(),
      name: myName.optional(),
      comeBack: z.literal(true, PICK_ONE).optional(),
    },
    PICK_ONE,
  )
  .refine(
    ({ memberId, name, comeBack }) =>
      comeBack ? memberId === undefined : (memberId === undefined) !== (name === undefined),
    PICK_ONE,
  );

// What a friend sees after opening the link. No sign-in needed, so we pick the
// fields one by one: no group id, userId, email or token.
async function getJoin(req, res) {
  const group = await findGroupByToken(req.params.token);
  const allMembers = await getAllMembers(group._id); // also people who left
  const members = allMembers.filter((member) => member.status === "active");
  const owner = allMembers.find((member) => member._id.equals(group.ownerMemberId));
  // The first person ever started the group. Maybe under a name that was merged into another one.
  const [first] = allMembers;
  const startedById = first.mergedInto || first._id;

  // Signed in and already in the group? Then the page can open the group. And who left it can
  // come back with the old name.
  const user = await findUserByToken(req.cookies[COOKIE_NAME]);
  const me = user && allMembers.find((member) => user._id.equals(member.userId));

  res.json({
    group: { name: group.name, status: group.status },
    // null if somebody else takes care of the group now.
    startedBy: owner?._id.equals(startedById) ? owner.name : null,
    people: members.map(toPublicMember),
    myGroupId: me?.status === "active" ? group.id : null,
    leftAs: me?.status === "left" ? me.name : null,
  });
}

async function postJoin(req, res) {
  const input = joinInput.safeParse(req.body);
  if (!input.success) return sendInputError(res, input);

  const member = await joinGroup(req.user, req.params.token, input.data);
  res.json({ groupId: member.groupId, memberId: member.id });
}

module.exports = { getJoin, postJoin };
