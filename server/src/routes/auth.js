const express = require("express");
const { getMe, logout } = require("../controllers/auth");

const router = express.Router();

router.get("/me", getMe);
router.post("/logout", logout);

module.exports = router;
