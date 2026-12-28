// Where to go after signing in. We accept only a join page, so nobody can use our
// sign-in page to send people to another website. The server has the same rule.
const JOIN_PAGE = /^\/join\/[A-Za-z0-9_-]{43}$/;

// Gives back the same address if it is a join page, or else "".
export function cleanNext(value) {
  return typeof value === "string" && JOIN_PAGE.test(value) ? value : "";
}
