const mongoose = require("mongoose");

const auditLogSchema = new mongoose.Schema(
  {
    seq: { type: Number, required: true, unique: true },
    actor: { type: String, required: true, trim: true },
    actorRole: { type: String, default: null },
    action: { type: String, required: true, trim: true },
    target: { type: String, default: null, trim: true },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
    prevHash: { type: String, required: true },
    entryHash: { type: String, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("AuditLog", auditLogSchema);
