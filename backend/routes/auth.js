const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const LoginAttempt = require("../models/LoginAttempt");

const router = express.Router();

const LOCKOUT_MS = 5 * 60 * 1000;
const MAX_FAILURES = 3;
const DUMMY_HASH = bcrypt.hashSync("dummy-timing-guard", 12);

const userQueues = new Map();

function enqueueForUser(username, task) {
  const prev = userQueues.get(username) || Promise.resolve();
  const next = prev.then(task, task);
  userQueues.set(username, next);
  next.finally(() => {
    if (userQueues.get(username) === next) {
      userQueues.delete(username);
    }
  });
  return next;
}

function remainingLockMinutes(lockedUntil, nowMs = Date.now()) {
  if (!lockedUntil) return 0;
  const diff = new Date(lockedUntil).getTime() - nowMs;
  if (diff <= 0) return 0;
  return Math.ceil(diff / 60000);
}

router.post("/login", async (req, res) => {
  try {
    const rawUsername = req.body && req.body.username;
    const rawPassword = req.body && req.body.password;

    if (typeof rawUsername !== "string" || typeof rawPassword !== "string") {
      return res.status(400).json({ error: "username and password are required" });
    }

    const normalized = rawUsername.trim().toLowerCase();
    if (normalized.length < 1 || normalized.length > 64) {
      return res.status(400).json({ error: "username must be 1 to 64 characters" });
    }
    if (rawPassword.length < 1 || rawPassword.length > 128) {
      return res.status(400).json({ error: "password must be 1 to 128 characters" });
    }

    const result = await enqueueForUser(normalized, async () => {
      const now = Date.now();
      const attempt = await LoginAttempt.findOne({ username: normalized });
      const minsLeft = remainingLockMinutes(attempt && attempt.lockedUntil, now);

      if (minsLeft > 0) {
        return {
          status: 429,
          body: {
            error: `Too many failed login attempts. Try again in ${minsLeft} minute(s).`,
          },
        };
      }

      if (attempt && attempt.lockedUntil) {
        attempt.failedCount = 0;
        attempt.lockedUntil = null;
        await attempt.save();
      }

      const user = await User.findOne({ username: normalized });
      const hashToCheck = user ? user.passwordHash : DUMMY_HASH;
      const passwordMatches = await bcrypt.compare(rawPassword, hashToCheck);
      const ok = Boolean(user && passwordMatches);

      if (ok) {
        if (attempt && (attempt.failedCount > 0 || attempt.lockedUntil)) {
          attempt.failedCount = 0;
          attempt.lockedUntil = null;
          await attempt.save();
        }
        const token = jwt.sign(
          { id: user._id, username: user.username, role: user.role },
          process.env.JWT_SECRET,
          { expiresIn: "8h" }
        );
        return {
          status: 200,
          body: { token, username: user.username, role: user.role },
        };
      }

      const nextCount = (attempt ? attempt.failedCount : 0) + 1;
      const lockedUntil =
        nextCount >= MAX_FAILURES ? new Date(Date.now() + LOCKOUT_MS) : null;

      await LoginAttempt.findOneAndUpdate(
        { username: normalized },
        { failedCount: nextCount, lockedUntil },
        { upsert: true }
      );

      if (lockedUntil) {
        const lockMins = remainingLockMinutes(lockedUntil, Date.now()) || 5;
        return {
          status: 429,
          body: {
            error: `Too many failed login attempts. Try again in ${lockMins} minute(s).`,
          },
        };
      }

      return { status: 401, body: { error: "Invalid username or password" } };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.remainingLockMinutes = remainingLockMinutes;

module.exports = router;
