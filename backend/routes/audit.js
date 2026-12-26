const express = require("express");
const AuditLog = require("../models/AuditLog");
const { verifyAuditChain } = require("../utils/audit");

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const logs = await AuditLog.find().sort({ seq: -1 }).limit(100);
    res.json(logs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/verify", async (req, res) => {
  try {
    const report = await verifyAuditChain();
    res.json(report);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/checkpoint", async (req, res) => {
  try {
    const latest = await AuditLog.findOne().sort({ seq: -1 });
    res.json({
      seq: latest ? latest.seq : 0,
      entryHash: latest ? latest.entryHash : "GENESIS",
      createdAt: latest ? latest.createdAt : null,
      exportedAt: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
