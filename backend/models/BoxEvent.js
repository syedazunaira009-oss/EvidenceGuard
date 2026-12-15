const mongoose = require("mongoose");

const boxEventSchema = new mongoose.Schema(
  {
    deviceId: { type: String, required: true, trim: true },
    state: { type: String, enum: ["OPEN", "CLOSED"], required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("BoxEvent", boxEventSchema);