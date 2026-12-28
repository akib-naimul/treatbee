const express = require("express");
const requireUser = require("../middleware/requireUser");
const noStore = require("../middleware/noStore");
const { getJoin, postJoin } = require("../controllers/join");

const router = express.Router();

router.use(noStore);

router.get("/:token", getJoin); // everybody with the link can look
router.post("/:token", requireUser, postJoin);

module.exports = router;
