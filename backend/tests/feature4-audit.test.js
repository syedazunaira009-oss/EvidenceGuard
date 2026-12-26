const assert = require("assert");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

// Safety check: NEVER run tests against any DB other than evidenceguard_test
function assertTestDatabaseUri(uri) {
  if (!uri) {
    throw new Error("MONGODB_URI must be set and point to evidenceguard_test");
  }
  const parsed = new URL(uri);
  const dbName = parsed.pathname.replace(/^\//, "");
  if (dbName !== "evidenceguard_test") {
    throw new Error(
      `Refusing to run tests against database "${dbName}". Expected "evidenceguard_test".`
    );
  }
}

assertTestDatabaseUri(process.env.MONGODB_URI);

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-only-jwt-secret-value";
process.env.DEVICE_API_KEY = process.env.DEVICE_API_KEY || "test-only-device-key";
process.env.AUDIT_HMAC_SECRET =
  process.env.AUDIT_HMAC_SECRET || "test-only-audit-hmac-secret";

const { server, io } = require("../server");
const User = require("../models/User");
const RfidCard = require("../models/RfidCard");
const FileRecord = require("../models/FileRecord");
const VerificationLog = require("../models/VerificationLog");
const LoginAttempt = require("../models/LoginAttempt");
const AuditLog = require("../models/AuditLog");

const TEST_USERS = ["test_f4_admin", "test_f4_viewer", "test_f4_created"];
const TEST_PASS = "TestPass123!";

async function req(baseUrl, pathStr, options = {}) {
  const res = await fetch(baseUrl + pathStr, options);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function cleanupTestData() {
  await Promise.all([
    User.deleteMany({ username: { $in: TEST_USERS } }),
    LoginAttempt.deleteMany({ username: { $in: TEST_USERS } }),
    RfidCard.deleteMany({ uid: { $regex: "^F4" } }),
    FileRecord.deleteMany({ originalName: "f4-test.txt" }),
    VerificationLog.deleteMany({ registeredName: "f4-test.txt" }),
    AuditLog.deleteMany({}),
  ]);
}

async function run() {
  await mongoose.connect(process.env.MONGODB_URI);
  await AuditLog.syncIndexes();
  await cleanupTestData();

  const hash = await bcrypt.hash(TEST_PASS, 10);
  await User.create({ username: "test_f4_admin", passwordHash: hash, role: "admin" });
  await User.create({ username: "test_f4_viewer", passwordHash: hash, role: "viewer" });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Login failure + login success logged
    const badLogin = await req(baseUrl, "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "test_f4_admin", password: "wrong" }),
    });
    assert.strictEqual(badLogin.status, 401);

    const adminLogin = await req(baseUrl, "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "test_f4_admin", password: TEST_PASS }),
    });
    assert.strictEqual(adminLogin.status, 200);
    const adminHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminLogin.data.token}`,
    };

    const viewerLogin = await req(baseUrl, "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "test_f4_viewer", password: TEST_PASS }),
    });
    const viewerHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${viewerLogin.data.token}`,
    };

    // 2. Viewer blocked on /api/audit* (403)
    assert.strictEqual((await req(baseUrl, "/api/audit", { headers: viewerHeaders })).status, 403);
    assert.strictEqual(
      (await req(baseUrl, "/api/audit/verify", { headers: viewerHeaders })).status,
      403
    );
    assert.strictEqual(
      (await req(baseUrl, "/api/audit/checkpoint", { headers: viewerHeaders })).status,
      403
    );

    // 3. Perform user, card, and file actions -> all logged
    const uCreate = await req(baseUrl, "/api/users", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        username: "test_f4_created",
        password: TEST_PASS,
        role: "viewer",
      }),
    });
    assert.strictEqual(uCreate.status, 201);

    const uRole = await req(baseUrl, `/api/users/${uCreate.data._id}/role`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ role: "admin" }),
    });
    assert.strictEqual(uRole.status, 200);

    const uUnlock = await req(baseUrl, `/api/users/${uCreate.data._id}/unlock`, {
      method: "POST",
      headers: adminHeaders,
    });
    assert.strictEqual(uUnlock.status, 200);

    const cReg = await req(baseUrl, "/api/cards", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ uid: "F4CARD01", ownerName: "Audit Owner" }),
    });
    assert.strictEqual(cReg.status, 201);

    const cPatch = await req(baseUrl, `/api/cards/${cReg.data._id}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ status: "disabled" }),
    });
    assert.strictEqual(cPatch.status, 200);

    const fdReg = new FormData();
    fdReg.append("file", new Blob(["audit file"]), "f4-test.txt");
    const fReg = await fetch(baseUrl + "/api/files/register", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminLogin.data.token}` },
      body: fdReg,
    });
    assert.strictEqual(fReg.status, 201);
    const fileId = (await fReg.json())._id;

    const fdVer = new FormData();
    fdVer.append("file", new Blob(["audit file"]), "f4-test.txt");
    const fVer = await fetch(baseUrl + `/api/files/${fileId}/verify`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminLogin.data.token}` },
      body: fdVer,
    });
    assert.strictEqual(fVer.status, 201);

    const fDel = await req(baseUrl, `/api/files/${fileId}`, {
      method: "DELETE",
      headers: adminHeaders,
    });
    assert.strictEqual(fDel.status, 200);

    // 4. Concurrency: 5 concurrent card registrations -> unbroken sequential chain
    const conc = await Promise.all(
      [1, 2, 3, 4, 5].map((i) =>
        req(baseUrl, "/api/cards", {
          method: "POST",
          headers: adminHeaders,
          body: JSON.stringify({ uid: `F4CONC0${i}`, ownerName: `User ${i}` }),
        })
      )
    );
    assert.ok(conc.every((r) => r.status === 201));

    // 5. Verify intact chain & checkpoint
    const verifyOk = await req(baseUrl, "/api/audit/verify", { headers: adminHeaders });
    assert.strictEqual(verifyOk.status, 200);
    assert.strictEqual(verifyOk.data.valid, true);
    assert.ok(verifyOk.data.totalCount >= 16);

    const cp = await req(baseUrl, "/api/audit/checkpoint", { headers: adminHeaders });
    assert.strictEqual(cp.status, 200);
    assert.strictEqual(cp.data.seq, verifyOk.data.latestSeq);
    assert.strictEqual(cp.data.entryHash, verifyOk.data.latestHash);

    // Verify no secrets leaked in any audit entry
    const allLogs = await AuditLog.find().lean();
    for (const entry of allLogs) {
      const s = JSON.stringify(entry);
      assert.ok(!s.includes(TEST_PASS));
      assert.ok(!s.includes(process.env.AUDIT_HMAC_SECRET));
    }

    // 6. Fail-closed test: missing AUDIT_HMAC_SECRET aborts mutation, but login failure still returns 401
    const savedHmac = process.env.AUDIT_HMAC_SECRET;
    delete process.env.AUDIT_HMAC_SECRET;

    const failCard = await req(baseUrl, "/api/cards", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ uid: "F4SHOULDNOTSAVE", ownerName: "No Save" }),
    });
    assert.strictEqual(failCard.status, 500);
    assert.strictEqual(await RfidCard.findOne({ uid: "F4SHOULDNOTSAVE" }), null);

    const failLogin = await req(baseUrl, "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "test_f4_admin", password: "wrong" }),
    });
    assert.strictEqual(failLogin.status, 401);

    process.env.AUDIT_HMAC_SECRET = savedHmac;

    // 7. Tampering detection: modify seq 3 details -> brokenSeq === 3
    await AuditLog.updateOne({ seq: 3 }, { $set: { "details.tampered": true } });
    const verifyTamper = await req(baseUrl, "/api/audit/verify", {
      headers: adminHeaders,
    });
    assert.strictEqual(verifyTamper.data.valid, false);
    assert.strictEqual(verifyTamper.data.brokenSeq, 3);

    // 8. Missing entry detection: delete seq 2 -> brokenSeq === 2
    await AuditLog.deleteOne({ seq: 2 });
    const verifyMissing = await req(baseUrl, "/api/audit/verify", {
      headers: adminHeaders,
    });
    assert.strictEqual(verifyMissing.data.valid, false);
    assert.strictEqual(verifyMissing.data.brokenSeq, 2);

    console.log("ALL FEATURE 4 TESTS PASSED");
  } finally {
    await cleanupTestData();
    io.close();
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
