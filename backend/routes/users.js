const express = require("express");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const User = require("../models/User");
const LoginAttempt = require("../models/LoginAttempt");
const { appendAuditLog, runWithAuditTransaction } = require("../utils/audit");

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const [users, attempts] = await Promise.all([
      User.find().select("_id username role createdAt").sort({ createdAt: -1 }),
      LoginAttempt.find({ lockedUntil: { $gt: new Date() } }).select("username lockedUntil"),
    ]);
    const lockedMap = new Map(attempts.map((a) => [a.username, a.lockedUntil]));
    res.json(
      users.map((u) => ({
        _id: u._id,
        username: u.username,
        role: u.role,
        createdAt: u.createdAt,
        lockedUntil: lockedMap.get(u.username) || null,
      }))
    );
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/", async (req, res) => {
  try {
    const rawUsername = req.body && req.body.username;
    const rawPassword = req.body && req.body.password;
    const role = req.body && req.body.role;

    if (typeof rawUsername !== "string" || typeof rawPassword !== "string") {
      return res.status(400).json({ error: "username and password are required" });
    }
    const username = rawUsername.trim().toLowerCase();
    if (username.length < 1 || username.length > 64) {
      return res.status(400).json({ error: "username must be 1 to 64 characters" });
    }
    if (rawPassword.length < 8 || rawPassword.length > 128) {
      return res.status(400).json({ error: "password must be 8 to 128 characters" });
    }
    if (!["admin", "viewer"].includes(role)) {
      return res.status(400).json({ error: "role must be admin or viewer" });
    }

    const passwordHash = await bcrypt.hash(rawPassword, 12);
    const user = await runWithAuditTransaction(async (session) => {
      await appendAuditLog(
        {
          actor: req.user.username,
          actorRole: req.user.role,
          action: "USER_CREATE",
          target: username,
          details: { role },
        },
        session
      );
      const [created] = await User.create(
        [{ username, passwordHash, role }],
        session ? { session } : undefined
      );
      return created;
    });

    res.status(201).json({
      _id: user._id,
      username: user.username,
      role: user.role,
      createdAt: user.createdAt,
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: "Username already exists" });
    }
    res.status(500).json({ error: err.message });
  }
});

router.patch("/:id/role", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid user id" });
    }
    const { role } = req.body || {};
    if (!["admin", "viewer"].includes(role)) {
      return res.status(400).json({ error: "role must be admin or viewer" });
    }
    if (String(req.params.id) === String(req.user.id)) {
      return res.status(400).json({ error: "You cannot change your own role" });
    }

    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    if (user.role === "admin" && role === "viewer") {
      const adminCount = await User.countDocuments({ role: "admin" });
      if (adminCount <= 1) {
        return res.status(400).json({ error: "Cannot demote the last admin" });
      }
    }

    const fromRole = user.role;
    await runWithAuditTransaction(async (session) => {
      await appendAuditLog(
        {
          actor: req.user.username,
          actorRole: req.user.role,
          action: "USER_ROLE_CHANGE",
          target: user.username,
          details: { fromRole, toRole: role },
        },
        session
      );
      user.role = role;
      await user.save(session ? { session } : undefined);
    });

    res.json({ _id: user._id, username: user.username, role: user.role });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/:id/unlock", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid user id" });
    }
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }
    await runWithAuditTransaction(async (session) => {
      await appendAuditLog(
        {
          actor: req.user.username,
          actorRole: req.user.role,
          action: "USER_UNLOCK",
          target: user.username,
        },
        session
      );
      await LoginAttempt.findOneAndUpdate(
        { username: user.username },
        { failedCount: 0, lockedUntil: null },
        session ? { session } : undefined
      );
    });
    res.json({ unlocked: true, username: user.username });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
