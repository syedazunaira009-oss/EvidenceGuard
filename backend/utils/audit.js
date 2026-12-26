const crypto = require("crypto");
const mongoose = require("mongoose");
const AuditLog = require("../models/AuditLog");

let auditQueue = Promise.resolve();

function enqueueAudit(task) {
  const next = auditQueue.then(task, task);
  auditQueue = next.catch(() => {});
  return next;
}

function getAuditSecret() {
  const secret = process.env.AUDIT_HMAC_SECRET;
  if (!secret || typeof secret !== "string") {
    throw new Error("AUDIT_HMAC_SECRET is not configured");
  }
  return secret;
}

function computeEntryHash(secret, entry) {
  const createdIso =
    entry.createdAt instanceof Date
      ? entry.createdAt.toISOString()
      : new Date(entry.createdAt).toISOString();
  const payload = JSON.stringify({
    seq: entry.seq,
    createdAt: createdIso,
    actor: entry.actor,
    actorRole: entry.actorRole ?? null,
    action: entry.action,
    target: entry.target ?? null,
    details: entry.details ?? {},
    prevHash: entry.prevHash,
  });
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

async function appendAuditLog(
  { actor, actorRole = null, action, target = null, details = {} },
  session = null
) {
  const secret = getAuditSecret();

  const runAttempt = async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const latestQuery = AuditLog.findOne().sort({ seq: -1 });
      if (session) latestQuery.session(session);
      const latest = await latestQuery;

      const seq = latest ? latest.seq + 1 : 1;
      const prevHash = latest ? latest.entryHash : "GENESIS";
      const createdAt = new Date();
      const entryHash = computeEntryHash(secret, {
        seq,
        createdAt,
        actor,
        actorRole,
        action,
        target,
        details,
        prevHash,
      });

      try {
        const [created] = await AuditLog.create(
          [
            {
              seq,
              createdAt,
              updatedAt: createdAt,
              actor,
              actorRole,
              action,
              target,
              details,
              prevHash,
              entryHash,
            },
          ],
          session ? { session } : undefined
        );
        return created;
      } catch (err) {
        if (err && err.code === 11000 && attempt < 4 && !session) {
          continue;
        }
        throw err;
      }
    }
    throw new Error("Failed to allocate atomic audit sequence");
  };

  if (session) {
    return runAttempt();
  }
  return enqueueAudit(runAttempt);
}

function isUnsupportedTransactionError(err) {
  if (!err) return false;
  return (
    err.code === 20 ||
    /Transaction numbers are only allowed on a replica set/i.test(err.message || "")
  );
}

async function runWithAuditTransaction(workFn) {
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const result = await workFn(session);
    await session.commitTransaction();
    return result;
  } catch (err) {
    try {
      await session.abortTransaction();
    } catch {
      // ignore abort errors if transaction never started
    }
    if (isUnsupportedTransactionError(err)) {
      return await workFn(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

async function verifyAuditChain() {
  const secret = getAuditSecret();
  const docs = await AuditLog.find().sort({ seq: 1 }).lean();
  let expectedSeq = 1;
  let expectedPrevHash = "GENESIS";

  for (const doc of docs) {
    if (doc.seq !== expectedSeq) {
      return {
        valid: false,
        totalCount: docs.length,
        brokenSeq: expectedSeq,
        reason: `Missing or unexpected sequence number (expected ${expectedSeq}, found ${doc.seq})`,
      };
    }
    if (doc.prevHash !== expectedPrevHash) {
      return {
        valid: false,
        totalCount: docs.length,
        brokenSeq: doc.seq,
        reason: "prevHash chain link mismatch",
      };
    }
    const expectedHash = computeEntryHash(secret, doc);
    if (doc.entryHash !== expectedHash) {
      return {
        valid: false,
        totalCount: docs.length,
        brokenSeq: doc.seq,
        reason: "entryHash HMAC mismatch (record tampered)",
      };
    }
    expectedSeq += 1;
    expectedPrevHash = doc.entryHash;
  }

  const latest = docs[docs.length - 1];
  return {
    valid: true,
    totalCount: docs.length,
    latestSeq: latest ? latest.seq : 0,
    latestHash: latest ? latest.entryHash : "GENESIS",
  };
}

module.exports = {
  appendAuditLog,
  runWithAuditTransaction,
  verifyAuditChain,
  computeEntryHash,
};
