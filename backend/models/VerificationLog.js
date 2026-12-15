const mongoose = require("mongoose");

const verificationLogSchema = new mongoose.Schema(
  {
    fileRecord: { type: mongoose.Schema.Types.ObjectId, ref: "FileRecord", required: true },
    registeredName: { type: String, required: true },
    checkedName: { type: String, default: null },
    expectedHash: { type: String, required: true },
    calculatedHash: { type: String, default: null },
    result: { type: String, enum: ["MATCH", "CHANGED", "UNAVAILABLE"], required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("VerificationLog", verificationLogSchema);