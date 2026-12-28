const express = require("express");
const { getMe, logout, sendCode, verifyCode } = require("../controllers/auth");

const router = express.Router();

router.get("/me", getMe);
router.post("/logout", logout);
router.post("/code/send", sendCode);
router.post("/code/verify", verifyCode);

module.exports = router;
