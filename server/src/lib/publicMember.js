// The member we show to the browser. We pick the fields one by one, so userId is never sent.
function toPublicMember(member) {
  return { id: member.id, name: member.name, joined: Boolean(member.userId) };
}

// Somebody who was merged with another person. Only old history points to this name. `mergedInto` is
// the id of the person who stayed.
function toPublicMerged(member) {
  return { ...toPublicMember(member), mergedInto: member.mergedInto };
}

module.exports = { toPublicMember, toPublicMerged };
