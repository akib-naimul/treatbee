const { z } = require("zod");
const { MAX_PEOPLE, createGroup, addMember, getMembers, getMyGroups } = require("../services/groups");
const { resetLink, disconnectMember } = require("../services/join");
const { text, myName, sendInputError } = require("../lib/input");
const { toPublicMember } = require("../lib/publicMember");

// ---------- What the browser may send ----------

const personName = text(
  40,
  "Please enter a name for each person.",
  "A person's name can have at most 40 characters.",
);

const createGroupInput = z.object(
  {
    name: text(60, "Please enter a group name.", "The group name can have at most 60 characters."),
    myName,
    people: z
      .array(personName, "Please send the people as a list of names.")
      .max(MAX_PEOPLE - 1, `A group can have at most ${MAX_PEOPLE} people.`), // and me
  },
  "Please enter a group name, your name and the people.",
);

const addMemberInput = z.object({ name: personName }, "Please enter a name.");

// ---------- What we show to the browser ----------

// We pick the fields one by one, so inviteToken is never sent.
function toPublicGroup({ group, me, members }) {
  return {
    group: {
      id: group.id,
      name: group.name,
      status: group.status,
      version: group.version,
      ownerMemberId: group.ownerMemberId,
    },
    myMemberId: me.id,
    members: members.map(toPublicMember),
  };
}

// ---------- Routes ----------

async function postGroup(req, res) {
  const input = createGroupInput.safeParse(req.body);
  if (!input.success) return sendInputError(res, input);

  const result = await createGroup(req.user, input.data);
  res.status(201).json(toPublicGroup(result));
}

async function listGroups(req, res) {
  const groups = await getMyGroups(req.user);
  res.json({
    groups: groups.map(({ group, memberCount }) => ({
      id: group.id,
      name: group.name,
      status: group.status,
      memberCount,
    })),
  });
}

async function getGroup(req, res) {
  const members = await getMembers(req.group._id);
  res.json(toPublicGroup({ group: req.group, me: req.member, members }));
}

async function postMember(req, res) {
  const input = addMemberInput.safeParse(req.body);
  if (!input.success) return sendInputError(res, input);

  const member = await addMember(req.group._id, req.member, input.data.name);
  res.status(201).json({ member: toPublicMember(member) });
}

// The secret part of the invite link. Every member can share it.
function getLink(req, res) {
  res.json({ token: req.group.inviteToken });
}

async function postLinkReset(req, res) {
  res.json({ token: await resetLink(req.group, req.member) });
}

async function postDisconnect(req, res) {
  const member = await disconnectMember(req.group._id, req.member, req.params.memberId);
  res.json({ member: toPublicMember(member) });
}

module.exports = {
  postGroup,
  listGroups,
  getGroup,
  postMember,
  getLink,
  postLinkReset,
  postDisconnect,
};
