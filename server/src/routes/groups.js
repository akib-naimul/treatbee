const express = require("express");
const requireUser = require("../middleware/requireUser");
const requireMember = require("../middleware/requireMember");
const { postGroup, listGroups, getGroup, postMember } = require("../controllers/groups");

const router = express.Router();

// These two run before every route below.
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store"); // never keep a copy of these answers
  next();
});
router.use(requireUser);

router.post("/", postGroup);
router.get("/", listGroups);
router.get("/:groupId", requireMember, getGroup);
router.post("/:groupId/members", requireMember, postMember);

module.exports = router;
