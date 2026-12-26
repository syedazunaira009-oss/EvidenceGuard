const mongoose = require("mongoose");

const syncLogSchema = new mongoose.Schema(
  {
    deviceId: { type: String, required: true, trim: true },
    bootId: { type: String, required: true, trim: true },
    droppedCount: { type: Number, default: 0 },
    batchSize: { type: Number, required: true },
    savedCount: { type: Number, required: true },
    duplicateCount: { type: Number, required: true },
    invalidCount: { type: Number, required: true },
    errorCount: { type: Number, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("SyncLog", syncLogSchema);
