const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const RfidCard = require("../models/RfidCard");
const requireRole = require("../middleware/requireRole");
const { appendAuditLog, runWithAuditTransaction } = require("../utils/audit");

// Register a card: { "uid": "A1B2C3D4", "ownerName": "Ali" }
router.post("/", requireRole("admin"), async (req, res) => {
  try {
    const { uid, ownerName } = req.body;
    if (!uid || !ownerName) {
      return res.status(400).json({ error: "uid and ownerName are required" });
    }
    const normalizedUid = String(uid).trim().toUpperCase();
    const trimmedOwner = String(ownerName).trim();

    const card = await runWithAuditTransaction(async (session) => {
      await appendAuditLog(
        {
          actor: req.user.username,
          actorRole: req.user.role,
          action: "CARD_REGISTER",
          target: normalizedUid,
          details: { ownerName: trimmedOwner },
        },
        session
      );
      const [created] = await RfidCard.create(
        [{ uid: normalizedUid, ownerName: trimmedOwner }],
        session ? { session } : undefined
      );
      return created;
    });

    res.status(201).json(card);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: "This card UID is already registered" });
    }
    res.status(500).json({ error: err.message });
  }
});

router.get("/", async (req, res) => {
  const cards = await RfidCard.find().sort({ createdAt: -1 });
  res.json(cards);
});

// Enable or disable a card: { "status": "active" } or { "status": "disabled" }
router.patch("/:id", requireRole("admin"), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid card id" });
    }
    const { status } = req.body;
    if (!["active", "disabled"].includes(status)) {
      return res.status(400).json({ error: "status must be active or disabled" });
    }
    const card = await RfidCard.findById(req.params.id);
    if (!card) return res.status(404).json({ error: "Card not found" });

    const fromStatus = card.status;
    await runWithAuditTransaction(async (session) => {
      await appendAuditLog(
        {
          actor: req.user.username,
          actorRole: req.user.role,
          action: "CARD_STATUS_CHANGE",
          target: card.uid,
          details: { fromStatus, toStatus: status },
        },
        session
      );
      card.status = status;
      await card.save(session ? { session } : undefined);
    });

    res.json(card);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
