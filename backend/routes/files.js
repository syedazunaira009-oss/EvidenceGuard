const express = require("express");
const crypto = require("crypto");
const multer = require("multer");
const mongoose = require("mongoose");

const FileRecord = require("../models/FileRecord");
const VerificationLog = require("../models/VerificationLog");

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB
});

const sha256Of = (buffer) =>
  crypto.createHash("sha256").update(buffer).digest("hex");

// Register a file: form-data field "file"
router.post("/register", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "Please upload a file (field name: file)" });
    }
    const record = await FileRecord.create({
      originalName: req.file.originalname,
      sha256: sha256Of(req.file.buffer),
      size: req.file.size,
    });
    res.status(201).json(record);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Verify a file against a registered record.
// No file uploaded => UNAVAILABLE
router.post("/:id/verify", upload.single("file"), async (req, res) => {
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

    const log = await VerificationLog.create({
      fileRecord: record._id,
      registeredName: record.originalName,
      checkedName: req.file ? req.file.originalname : null,
      expectedHash: record.sha256,
      calculatedHash,
      result,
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
// Delete a registered file record (admin only, protected by auth in server.js)
router.delete("/:id", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid record id" });
    }
    const record = await FileRecord.findByIdAndDelete(req.params.id);
    if (!record) {
      return res.status(404).json({ error: "File record not found" });
    }
    res.json({ deleted: true, originalName: record.originalName });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
module.exports = router;