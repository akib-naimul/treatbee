const express = require("express");
const { getMe, logout, sendCode, verifyCode } = require("../controllers/auth");
const { startGoogle, finishGoogle } = require("../controllers/google");
const { rateLimit } = require("../middleware/rateLimit");

const router = express.Router();

router.get("/me", getMe);
router.post("/logout", logout);
router.post("/code/send", rateLimit("code-send"), sendCode);
router.post("/code/verify", rateLimit("code-verify"), verifyCode);
router.get("/google", startGoogle);
router.get("/google/callback", finishGoogle);

module.exports = router;
