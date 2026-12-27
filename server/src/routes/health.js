const express = require("express");
const mongoose = require("mongoose");

const router = express.Router();

// Is the API running, and can it reach the database?
router.get("/health", (req, res) => {
  const connected = mongoose.connection.readyState === 1; // 1 means connected
  res.status(connected ? 200 : 503).json({
    status: connected ? "ok" : "error",
    database: connected ? "connected" : "not connected",
  });
});

module.exports = router;