const express = require("express");
const router = express.Router();

const RfidCard = require("../models/RfidCard");
const AccessEvent = require("../models/AccessEvent");
const BoxEvent = require("../models/BoxEvent");
const auth = require("../middleware/auth");
const deviceAuth = require("../middleware/deviceAuth");

// ESP32 sends: { "deviceId": "box-01", "state": "OPEN" }
router.post("/box", deviceAuth, async (req, res) => {
  try {
    const { deviceId, state } = req.body;
    if (!deviceId || !["OPEN", "CLOSED"].includes(state)) {
      return res.status(400).json({ error: "deviceId and state (OPEN or CLOSED) are required" });
    }
    const event = await BoxEvent.create({ deviceId, state });
    res.status(201).json(event);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ESP32 sends: { "deviceId": "box-01", "cardUid": "A1B2C3D4" }
// The server decides GRANTED or DENIED by checking the card list.
router.post("/access", deviceAuth, async (req, res) => {
  try {
    const { deviceId, cardUid } = req.body;
    if (!deviceId || !cardUid) {
      return res.status(400).json({ error: "deviceId and cardUid are required" });
    }
    const card = await RfidCard.findOne({
      uid: String(cardUid).trim().toUpperCase(),
    });
    const granted = card && card.status === "active";
    const event = await AccessEvent.create({
      deviceId,
      cardUid,
      decision: granted ? "GRANTED" : "DENIED",
      ownerName: card ? card.ownerName : null,
    });
    res.status(201).json(event);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Latest events for the dashboard (login required)
router.get("/box", auth, async (req, res) => {
  const events = await BoxEvent.find().sort({ createdAt: -1 }).limit(50);
  res.json(events);
});

router.get("/access", auth, async (req, res) => {
  const events = await AccessEvent.find().sort({ createdAt: -1 }).limit(50);
  res.json(events);
});

module.exports = router;