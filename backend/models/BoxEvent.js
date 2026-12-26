const mongoose = require("mongoose");

const boxEventSchema = new mongoose.Schema(
  {
    deviceId: { type: String, required: true, trim: true },
    state: { type: String, enum: ["OPEN", "CLOSED"], required: true },
    source: { type: String, enum: ["live", "offline-sync"], default: "live" },
    bootId: { type: String, default: null, trim: true },
    seq: { type: Number, default: null },
    deviceReportedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

boxEventSchema.index(
  { deviceId: 1, bootId: 1, seq: 1 },
  {
    unique: true,
    partialFilterExpression: {
      seq: { $type: "number" },
      bootId: { $type: "string" },
    },
  }
);

module.exports = mongoose.model("BoxEvent", boxEventSchema);