const mongoose = require("mongoose");

const rfidCardSchema = new mongoose.Schema(
  {
    uid: { type: String, required: true, unique: true, uppercase: true, trim: true },
    ownerName: { type: String, required: true, trim: true },
    status: { type: String, enum: ["active", "disabled"], default: "active" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("RfidCard", rfidCardSchema);