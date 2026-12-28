const express = require("express");
const requireUser = require("../middleware/requireUser");
const requireMember = require("../middleware/requireMember");
const noStore = require("../middleware/noStore");
const {
  postGroup,
  listGroups,
  getGroup,
  postMember,
  getLink,
  postLinkReset,
  postDisconnect,
} = require("../controllers/groups");

const router = express.Router();

// These two run before every route below.
router.use(noStore);
router.use(requireUser);

router.post("/", postGroup);
router.get("/", listGroups);
router.get("/:groupId", requireMember, getGroup);
router.post("/:groupId/members", requireMember, postMember);
router.post("/:groupId/members/:memberId/disconnect", requireMember, postDisconnect);
router.get("/:groupId/link", requireMember, getLink);
router.post("/:groupId/link/reset", requireMember, postLinkReset);

module.exports = router;
