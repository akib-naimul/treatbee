const { z } = require("zod");
const { MAX_PEOPLE, createGroup, addMember, getMembers, getMyGroups } = require("../services/groups");
const sendError = require("../lib/sendError");

// ---------- What the browser may send ----------

// Remove spaces around the text and turn many spaces into one. Then check the length.
const text = (max, emptyMessage, longMessage) =>
  z
    .string(emptyMessage)
    .transform((value) => value.trim().replace(/\s+/g, " "))
    .pipe(z.string().min(1, emptyMessage).max(max, longMessage));

const personName = text(
  40,
  "Please enter a name for each person.",
  "A person's name can have at most 40 characters.",
);

const createGroupInput = z.object(
  {
    name: text(60, "Please enter a group name.", "The group name can have at most 60 characters."),
    myName: text(40, "Please enter your name.", "Your name can have at most 40 characters."),
    people: z
      .array(personName, "Please send the people as a list of names.")
      .max(MAX_PEOPLE - 1, `A group can have at most ${MAX_PEOPLE} people.`), // and me
  },
  "Please enter a group name, your name and the people.",
);

const addMemberInput = z.object({ name: personName }, "Please enter a name.");

// Send the first problem. Every message above says what to fix.
function sendInputError(res, input) {
  sendError(res, 400, "INVALID_INPUT", input.error.issues[0].message);
}

// ---------- What we show to the browser ----------

// We pick the fields one by one, so userId, email and inviteToken are never sent.
function toPublicMember(member) {
  return { id: member.id, name: member.name, joined: Boolean(member.userId) };
}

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

module.exports = { postGroup, listGroups, getGroup, postMember };
