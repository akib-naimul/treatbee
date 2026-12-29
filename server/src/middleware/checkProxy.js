const crypto = require("node:crypto");
const sendError = require("../lib/sendError");

const hash = (text) => crypto.createHash("sha256").update(text).digest();

// Only our website knows PROXY_SECRET. web/proxy.js adds it to every request.
function hasRightSecret(req) {
  const secret = process.env.PROXY_SECRET;
  if (!secret) return false;
  // timingSafeEqual always takes the same time, so nobody can guess the secret letter by
  // letter. It needs two values with the same length, and a hash always has the same length.
  return crypto.timingSafeEqual(hash(req.get("x-proxy-secret") || ""), hash(secret));
}

// Runs first. On the live site, only our website can use the API.
function checkProxy(req, res, next) {
  const isFromWebsite = hasRightSecret(req);
  // Render asks this address if the server is still running.
  const isHealthCheck = req.method === "GET" && req.path === "/api/health";

  if (process.env.NODE_ENV === "production" && !isFromWebsite && !isHealthCheck) {
    return sendError(res, 403, "NOT_FROM_WEBSITE", "Please use the Treatbee website.");
  }

  // Anybody can write x-visitor-ip, so we believe it only together with the secret.
  req.visitorIp = (isFromWebsite && req.get("x-visitor-ip")) || req.socket.remoteAddress;
  next();
}

module.exports = checkProxy;
