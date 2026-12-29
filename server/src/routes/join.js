const express = require("express");
const requireUser = require("../middleware/requireUser");
const noStore = require("../middleware/noStore");
const { rateLimit } = require("../middleware/rateLimit");
const { getJoin, postJoin } = require("../controllers/join");

const router = express.Router();

router.use(noStore);

router.get("/:token", rateLimit("join-open"), getJoin); // everybody with the link can look
router.post("/:token", requireUser, rateLimit("join-post"), postJoin);

module.exports = router;
