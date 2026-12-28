// The member we show to the browser. We pick the fields one by one, so userId is never sent.
function toPublicMember(member) {
  return { id: member.id, name: member.name, joined: Boolean(member.userId) };
}

module.exports = { toPublicMember };
