const express = require("express");
const router = express.Router();

const RfidCard = require("../models/RfidCard");
const AccessEvent = require("../models/AccessEvent");
const BoxEvent = require("../models/BoxEvent");
const SyncLog = require("../models/SyncLog");
const auth = require("../middleware/auth");
const deviceAuth = require("../middleware/deviceAuth");

const ISO_DATE_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

const deviceQueues = new Map();

function enqueueForDevice(deviceId, task) {
  const prev = deviceQueues.get(deviceId) || Promise.resolve();
  const next = prev.then(task, task);
  deviceQueues.set(deviceId, next);
  next.finally(() => {
    if (deviceQueues.get(deviceId) === next) {
      deviceQueues.delete(deviceId);
    }
  });
  return next;
}

function safeEmit(req, eventName, payload) {
  try {
    const io = req.app.get("io");
    if (io) io.emit(eventName, payload);
  } catch {
    // Socket emit errors must never fail or slow down HTTP responses
  }
}

function parseIsoDateOrNull(val) {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!ISO_DATE_RE.test(trimmed)) return null;
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return null;
  return new Date(ms);
}

function computeGapsFromEvents(boxDocs, accessDocs) {
  const grouped = new Map();
  for (const doc of [...boxDocs, ...accessDocs]) {
    if (typeof doc.seq !== "number" || !doc.bootId) continue;
    const key = `${doc.deviceId}\0${doc.bootId}`;
    if (!grouped.has(key)) {
      grouped.set(key, { deviceId: doc.deviceId, bootId: doc.bootId, seqs: new Set() });
    }
    grouped.get(key).seqs.add(doc.seq);
  }

  const gaps = [];
  for (const entry of grouped.values()) {
    const sorted = Array.from(entry.seqs).sort((a, b) => a - b);
    const ranges = [];
    let expected = 1;
    for (const seq of sorted) {
      if (seq > expected) {
        ranges.push({ fromSeq: expected, toSeq: seq - 1 });
      }
      expected = seq + 1;
    }
    if (ranges.length > 0) {
      gaps.push({ deviceId: entry.deviceId, bootId: entry.bootId, ranges });
    }
  }
  return gaps;
}

// ESP32 sends: { "deviceId": "box-01", "state": "OPEN" }
router.post("/box", deviceAuth, async (req, res) => {
  try {
    const { deviceId, state } = req.body;
    if (!deviceId || !["OPEN", "CLOSED"].includes(state)) {
      return res.status(400).json({ error: "deviceId and state (OPEN or CLOSED) are required" });
    }
    const event = await BoxEvent.create({ deviceId, state });
    safeEmit(req, "box:new", event);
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
    safeEmit(req, "access:new", event);
    res.status(201).json(event);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Batch offline/online sync endpoint
router.post("/sync", deviceAuth, async (req, res) => {
  try {
    const rawDeviceId = typeof req.body.deviceId === "string" ? req.body.deviceId.trim() : "";
    const rawBootId = typeof req.body.bootId === "string" ? req.body.bootId.trim() : "";
    const droppedCount =
      req.body.droppedCount === undefined ? 0 : req.body.droppedCount;
    const events = req.body.events;

    if (!rawDeviceId || rawDeviceId.length > 64) {
      return res.status(400).json({ error: "deviceId must be a non-empty string (max 64 chars)" });
    }
    if (!rawBootId || rawBootId.length > 64) {
      return res.status(400).json({ error: "bootId must be a non-empty string (max 64 chars)" });
    }
    if (!Number.isSafeInteger(droppedCount) || droppedCount < 0) {
      return res.status(400).json({ error: "droppedCount must be a non-negative integer" });
    }
    if (!Array.isArray(events) || events.length === 0 || events.length > 100) {
      return res.status(400).json({ error: "events must be an array of 1 to 100 items" });
    }

    const seenSeqs = new Set();
    const invalidResults = [];
    const validEvents = [];

    for (const item of events) {
      const seq = item && item.seq;
      if (!Number.isSafeInteger(seq) || seq < 1) {
        invalidResults.push({ seq: seq ?? null, status: "invalid", reason: "seq must be a safe integer >= 1" });
        continue;
      }
      if (seenSeqs.has(seq)) {
        invalidResults.push({ seq, status: "invalid", reason: "Duplicate seq in batch" });
        continue;
      }
      seenSeqs.add(seq);

      if (!item || !["box", "access"].includes(item.type)) {
        invalidResults.push({ seq, status: "invalid", reason: "type must be box or access" });
        continue;
      }
      if (item.type === "box" && !["OPEN", "CLOSED"].includes(item.state)) {
        invalidResults.push({ seq, status: "invalid", reason: "state must be OPEN or CLOSED" });
        continue;
      }
      if (item.type === "access" && (typeof item.cardUid !== "string" || !item.cardUid.trim())) {
        invalidResults.push({ seq, status: "invalid", reason: "cardUid is required" });
        continue;
      }

      validEvents.push({
        seq,
        type: item.type,
        state: item.state,
        cardUid: item.cardUid ? item.cardUid.trim() : null,
        deviceReportedAt: parseIsoDateOrNull(item.deviceReportedAt),
      });
    }

    validEvents.sort((a, b) => a.seq - b.seq);

    const outcome = await enqueueForDevice(rawDeviceId, async () => {
      const processedResults = [];
      let savedCount = 0;
      let duplicateCount = 0;
      let errorCount = 0;

      for (const ev of validEvents) {
        try {
          const query = { deviceId: rawDeviceId, bootId: rawBootId, seq: ev.seq };
          const [existsBox, existsAccess] = await Promise.all([
            BoxEvent.exists(query),
            AccessEvent.exists(query),
          ]);
          if (existsBox || existsAccess) {
            duplicateCount += 1;
            processedResults.push({ seq: ev.seq, status: "duplicate" });
            continue;
          }

          if (ev.type === "box") {
            const saved = await BoxEvent.create({
              deviceId: rawDeviceId,
              state: ev.state,
              source: "offline-sync",
              bootId: rawBootId,
              seq: ev.seq,
              deviceReportedAt: ev.deviceReportedAt,
            });
            safeEmit(req, "box:new", saved);
            savedCount += 1;
            processedResults.push({ seq: ev.seq, status: "saved", id: saved._id });
          } else {
            const card = await RfidCard.findOne({
              uid: ev.cardUid.toUpperCase(),
            });
            const granted = card && card.status === "active";
            const saved = await AccessEvent.create({
              deviceId: rawDeviceId,
              cardUid: ev.cardUid,
              decision: granted ? "GRANTED" : "DENIED",
              ownerName: card ? card.ownerName : null,
              source: "offline-sync",
              bootId: rawBootId,
              seq: ev.seq,
              deviceReportedAt: ev.deviceReportedAt,
            });
            safeEmit(req, "access:new", saved);
            savedCount += 1;
            processedResults.push({
              seq: ev.seq,
              status: "saved",
              id: saved._id,
              decision: saved.decision,
            });
          }
        } catch (err) {
          if (err && err.code === 11000) {
            duplicateCount += 1;
            processedResults.push({ seq: ev.seq, status: "duplicate" });
          } else {
            errorCount += 1;
            processedResults.push({
              seq: ev.seq,
              status: "error",
              reason: "Server error saving event",
            });
          }
        }
      }

      const invalidCount = invalidResults.length;
      const recordedDropped = savedCount > 0 ? droppedCount : 0;

      if (recordedDropped > 0 || invalidCount > 0 || errorCount > 0) {
        await SyncLog.create({
          deviceId: rawDeviceId,
          bootId: rawBootId,
          droppedCount: recordedDropped,
          batchSize: events.length,
          savedCount,
          duplicateCount,
          invalidCount,
          errorCount,
        });
      }

      return {
        deviceId: rawDeviceId,
        bootId: rawBootId,
        savedCount,
        duplicateCount,
        invalidCount,
        errorCount,
        droppedCountRecorded: recordedDropped,
        results: [...processedResults, ...invalidResults],
      };
    });

    res.status(outcome.errorCount > 0 ? 207 : 200).json(outcome);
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

router.get("/sync-logs", auth, async (req, res) => {
  try {
    const [logs, boxSeqs, accessSeqs] = await Promise.all([
      SyncLog.find().sort({ createdAt: -1 }).limit(20),
      BoxEvent.find({ seq: { $type: "number" }, bootId: { $type: "string" } }).select(
        "deviceId bootId seq"
      ),
      AccessEvent.find({ seq: { $type: "number" }, bootId: { $type: "string" } }).select(
        "deviceId bootId seq"
      ),
    ]);
    const gaps = computeGapsFromEvents(boxSeqs, accessSeqs);
    res.json({ logs, gaps });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
