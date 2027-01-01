const express = require("express");
const requireUser = require("../middleware/requireUser");
const requireMember = require("../middleware/requireMember");
const noStore = require("../middleware/noStore");
const {
  postGroup,
  listGroups,
  getGroup,
  patchGroup,
  removeGroup,
  postMember,
  patchMember,
  deleteMember,
  postBringBack,
  postMerge,
  getLink,
  postLinkReset,
  postDisconnect,
} = require("../controllers/groups");
const {
  getExpense,
  postExpense,
  patchExpense,
  removeExpense,
  postRestore,
} = require("../controllers/expenses");
const { postPayment, postChange } = require("../controllers/payments");

const router = express.Router();

// These two run before every route below.
router.use(noStore);
router.use(requireUser);

router.post("/", postGroup);
router.get("/", listGroups);
router.get("/:groupId", requireMember, getGroup);
router.patch("/:groupId", requireMember, patchGroup);
router.delete("/:groupId", requireMember, removeGroup);
router.post("/:groupId/members", requireMember, postMember);
router.post("/:groupId/members/merge", requireMember, postMerge);
router.patch("/:groupId/members/:memberId", requireMember, patchMember);
router.delete("/:groupId/members/:memberId", requireMember, deleteMember);
router.post("/:groupId/members/:memberId/bring-back", requireMember, postBringBack);
router.post("/:groupId/members/:memberId/disconnect", requireMember, postDisconnect);
router.get("/:groupId/link", requireMember, getLink);
router.post("/:groupId/link/reset", requireMember, postLinkReset);
router.post("/:groupId/expenses", requireMember, postExpense);
router.get("/:groupId/expenses/:expenseId", requireMember, getExpense);
router.patch("/:groupId/expenses/:expenseId", requireMember, patchExpense);
router.delete("/:groupId/expenses/:expenseId", requireMember, removeExpense);
router.post("/:groupId/expenses/:expenseId/restore", requireMember, postRestore);
router.post("/:groupId/settlements", requireMember, postPayment);
router.post("/:groupId/settlements/:settlementId/confirm", requireMember, postChange("confirm"));
router.post("/:groupId/settlements/:settlementId/reject", requireMember, postChange("reject"));
router.post("/:groupId/settlements/:settlementId/cancel", requireMember, postChange("cancel"));

module.exports = router;
