// The group we show to the browser. We pick the fields one by one, so inviteToken is never sent.
function toPublicGroup(group) {
  return {
    id: group.id,
    name: group.name,
    status: group.status,
    version: group.version,
    ownerMemberId: group.ownerMemberId,
  };
}

module.exports = { toPublicGroup };
