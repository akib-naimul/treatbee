// Browsers and servers in between must never keep a copy of these answers.
function noStore(req, res, next) {
  res.set("Cache-Control", "no-store");
  next();
}

module.exports = noStore;
