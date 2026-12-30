const express = require("express");
const requireUser = require("../middleware/requireUser");
const noStore = require("../middleware/noStore");
const { listActivity } = require("../controllers/activity");

const router = express.Router();

router.get("/", noStore, requireUser, listActivity);

module.exports = router;
