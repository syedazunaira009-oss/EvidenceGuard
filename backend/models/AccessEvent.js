const mongoose = require("mongoose");

const accessEventSchema = new mongoose.Schema(
  {
    deviceId: { type: String, required: true, trim: true },
    cardUid: { type: String, default: null, uppercase: true, trim: true },
    decision: { type: String, enum: ["GRANTED", "DENIED"], required: true },
    ownerName: { type: String, default: null },
    source: { type: String, enum: ["live", "offline-sync"], default: "live" },
    bootId: { type: String, default: null, trim: true },
    seq: { type: Number, default: null },
    deviceReportedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

accessEventSchema.index(
  { deviceId: 1, bootId: 1, seq: 1 },
  {
    unique: true,
    partialFilterExpression: {
      seq: { $type: "number" },
      bootId: { $type: "string" },
    },
  }
);

module.exports = mongoose.model("AccessEvent", accessEventSchema);