const mongoose = require("mongoose");

const accessEventSchema = new mongoose.Schema(
  {
    deviceId: { type: String, required: true, trim: true },
    cardUid: { type: String, default: null, uppercase: true, trim: true },
    decision: { type: String, enum: ["GRANTED", "DENIED"], required: true },
    ownerName: { type: String, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model("AccessEvent", accessEventSchema);