const SAFE_METHODS = ["GET", "HEAD", "OPTIONS"]; // these only read data

// Block changes that come from another website.
function checkOrigin(req, res, next) {
  if (SAFE_METHODS.includes(req.method)) return next();

  // The browser writes the Origin header. A web page cannot fake it.
  const origin = req.get("Origin");
  if (origin && origin === process.env.WEB_URL) return next();

  res.status(403).json({
    error: { code: "BAD_ORIGIN", message: "This request did not come from Treatbee." },
  });
}

module.exports = checkOrigin;
