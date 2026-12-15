const express = require("express");
const router = express.Router();
const RfidCard = require("../models/RfidCard");

// Register a card: { "uid": "A1B2C3D4", "ownerName": "Ali" }
router.post("/", async (req, res) => {
  try {
    const { uid, ownerName } = req.body;
    if (!uid || !ownerName) {
      return res.status(400).json({ error: "uid and ownerName are required" });
    }
    const card = await RfidCard.create({ uid, ownerName });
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

module.exports = router;