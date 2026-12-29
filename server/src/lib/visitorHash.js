const crypto = require("node:crypto");
const net = require("node:net");

// The part of an internet address that belongs to one visitor.
function networkOf(ip) {
  // An IPv4 address inside an IPv6 address, like ::ffff:203.0.113.7
  const address = String(ip).replace(/^::ffff:(?=\d+\.)/i, "");
  if (net.isIPv4(address)) return address;
  if (!net.isIPv6(address)) return "unknown"; // all visitors like this are counted together

  // One IPv6 address can be written in many ways. URL always writes it in the same short way.
  const short = new URL(`http://[${address.split("%")[0]}]`).hostname.slice(1, -1);

  // It has 8 groups of 16 bits. "::" stands for the groups that are all 0, so write them again.
  const [start, end] = short.split("::").map((part) => part.split(":").filter(Boolean));
  const zeros = end ? Array(8 - start.length - end.length).fill("0") : [];
  const groups = [...start, ...zeros, ...(end || [])];
  return groups.slice(0, 4).join(":"); // the first 64 bits: one home or one phone
}

// We never save an address, only this hash of it. Without CODE_SECRET nobody can make the
// same hash, so nobody can try all addresses to find the right one.
function visitorHash(ip) {
  return crypto
    .createHmac("sha256", process.env.CODE_SECRET)
    .update(`visitor ${networkOf(ip)}`)
    .digest("hex");
}

module.exports = visitorHash;
