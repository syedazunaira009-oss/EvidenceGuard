const mongoose = require("mongoose");

const fileRecordSchema = new mongoose.Schema(
  {
    originalName: { type: String, required: true, trim: true },
    sha256: { type: String, required: true },
    size: { type: Number, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("FileRecord", fileRecordSchema);