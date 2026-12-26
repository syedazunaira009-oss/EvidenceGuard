const express = require("express");
const crypto = require("crypto");
const multer = require("multer");
const mongoose = require("mongoose");

const FileRecord = require("../models/FileRecord");
const VerificationLog = require("../models/VerificationLog");
const requireRole = require("../middleware/requireRole");
const { appendAuditLog, runWithAuditTransaction } = require("../utils/audit");

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB
});

const sha256Of = (buffer) =>
  crypto.createHash("sha256").update(buffer).digest("hex");

// Register a file: form-data field "file"
router.post("/register", requireRole("admin"), upload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "Please upload a file (field name: file)" });
    }
    const sha256 = sha256Of(req.file.buffer);
    const record = await runWithAuditTransaction(async (session) => {
      await appendAuditLog(
        {
          actor: req.user.username,
          actorRole: req.user.role,
          action: "FILE_REGISTER",
          target: req.file.originalname,
          details: { sha256, size: req.file.size },
        },
        session
      );
      const [created] = await FileRecord.create(
        [
          {
            originalName: req.file.originalname,
            sha256,
            size: req.file.size,
          },
        ],
        session ? { session } : undefined
      );
      return created;
    });

    res.status(201).json(record);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Verify a file against a registered record.
// No file uploaded => UNAVAILABLE
router.post("/:id/verify", requireRole("admin"), upload.single("file"), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid record id" });
    }
    const record = await FileRecord.findById(req.params.id);
    if (!record) {
      return res.status(404).json({ error: "File record not found" });
    }

    let result = "UNAVAILABLE";
    let calculatedHash = null;
    if (req.file) {
      calculatedHash = sha256Of(req.file.buffer);
      result = calculatedHash === record.sha256 ? "MATCH" : "CHANGED";
    }
    const checkedName = req.file ? req.file.originalname : null;

    const log = await runWithAuditTransaction(async (session) => {
      await appendAuditLog(
        {
          actor: req.user.username,
          actorRole: req.user.role,
          action: "FILE_VERIFY",
          target: record.originalName,
          details: { result, checkedName },
        },
        session
      );
      const [created] = await VerificationLog.create(
        [
          {
            fileRecord: record._id,
            registeredName: record.originalName,
            checkedName,
            expectedHash: record.sha256,
            calculatedHash,
            result,
          },
        ],
        session ? { session } : undefined
      );
      return created;
    });

    res.status(201).json(log);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/", async (req, res) => {
  const records = await FileRecord.find().sort({ createdAt: -1 }).limit(50);
  res.json(records);
});

router.get("/logs", async (req, res) => {
  const logs = await VerificationLog.find().sort({ createdAt: -1 }).limit(50);
  res.json(logs);
});

// Delete a registered file record (admin only)
router.delete("/:id", requireRole("admin"), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid record id" });
    }
    const record = await FileRecord.findById(req.params.id);
    if (!record) {
      return res.status(404).json({ error: "File record not found" });
    }

    await runWithAuditTransaction(async (session) => {
      await appendAuditLog(
        {
          actor: req.user.username,
          actorRole: req.user.role,
          action: "FILE_DELETE",
          target: record.originalName,
          details: { fileId: String(record._id), sha256: record.sha256 },
        },
        session
      );
      await FileRecord.deleteOne(
        { _id: record._id },
        session ? { session } : undefined
      );
    });

    res.json({ deleted: true, originalName: record.originalName });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
