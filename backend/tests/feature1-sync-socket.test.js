const assert = require("assert");
const path = require("path");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { io: createClient } = require(
  path.resolve(__dirname, "../../frontend/node_modules/socket.io-client")
);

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

const { server, io } = require("../server");
const User = require("../models/User");
const RfidCard = require("../models/RfidCard");
const BoxEvent = require("../models/BoxEvent");
const AccessEvent = require("../models/AccessEvent");
const SyncLog = require("../models/SyncLog");
const FileRecord = require("../models/FileRecord");
const VerificationLog = require("../models/VerificationLog");

const TEST_DEVICE_PREFIX = "test-box-f1-";
const TEST_USER = "test_f1_admin";
const TEST_PASS = "TestPass123!";

async function request(baseUrl, pathStr, options = {}) {
  const res = await fetch(baseUrl + pathStr, options);
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

function connectSocket(baseUrl, token) {
  return new Promise((resolve, reject) => {
    const client = createClient(baseUrl, {
      auth: token ? { token } : {},
      reconnection: false,
      timeout: 3000,
    });
    client.once("connect", () => resolve(client));
    client.once("connect_error", (err) => {
      client.close();
      reject(err);
    });
  });
}

async function cleanupTestData() {
  await Promise.all([
    User.deleteMany({ username: TEST_USER }),
    RfidCard.deleteMany({ uid: { $in: ["F1ACTIVE1", "F1DISABLED1"] } }),
    BoxEvent.deleteMany({ deviceId: { $regex: `^${TEST_DEVICE_PREFIX}` } }),
    AccessEvent.deleteMany({ deviceId: { $regex: `^${TEST_DEVICE_PREFIX}` } }),
    SyncLog.deleteMany({ deviceId: { $regex: `^${TEST_DEVICE_PREFIX}` } }),
    FileRecord.deleteMany({ originalName: "f1-test-evidence.txt" }),
    VerificationLog.deleteMany({ registeredName: "f1-test-evidence.txt" }),
  ]);
}

async function run() {
  await mongoose.connect(process.env.MONGODB_URI);
  await Promise.all([BoxEvent.syncIndexes(), AccessEvent.syncIndexes()]);
  await cleanupTestData();

  const passwordHash = await bcrypt.hash(TEST_PASS, 10);
  await User.create({ username: TEST_USER, passwordHash, role: "admin" });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const deviceHeaders = {
    "Content-Type": "application/json",
    "x-api-key": process.env.DEVICE_API_KEY,
  };

  try {
    // 1. Baseline: health & login
    const health = await request(baseUrl, "/api/health");
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.data.database, "connected");

    const badLogin = await request(baseUrl, "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: TEST_USER, password: "wrong" }),
    });
    assert.strictEqual(badLogin.status, 401);

    const login = await request(baseUrl, "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: TEST_USER, password: TEST_PASS }),
    });
    assert.strictEqual(login.status, 200);
    const token = login.data.token;
    assert.ok(token);
    const authHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    };

    // 2. Baseline: RFID cards & live events
    const c1 = await request(baseUrl, "/api/cards", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ uid: "F1ACTIVE1", ownerName: "Alice" }),
    });
    assert.strictEqual(c1.status, 201);

    const c2 = await request(baseUrl, "/api/cards", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ uid: "F1DISABLED1", ownerName: "Bob" }),
    });
    assert.strictEqual(c2.status, 201);
    const c2Patch = await request(baseUrl, `/api/cards/${c2.data._id}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ status: "disabled" }),
    });
    assert.strictEqual(c2Patch.status, 200);

    // 3. Socket auth tests
    await assert.rejects(() => connectSocket(baseUrl, null), /Login required/);
    await assert.rejects(
      () => connectSocket(baseUrl, "not-a-valid-jwt"),
      /Invalid or expired token/
    );
    const expiredJwt = jwt.sign(
      { id: "u1", username: TEST_USER, role: "admin" },
      process.env.JWT_SECRET,
      { expiresIn: -10 }
    );
    await assert.rejects(
      () => connectSocket(baseUrl, expiredJwt),
      /Invalid or expired token/
    );

    const socket = await connectSocket(baseUrl, token);
    const receivedBox = [];
    const receivedAccess = [];
    socket.on("box:new", (ev) => receivedBox.push(ev));
    socket.on("access:new", (ev) => receivedAccess.push(ev));

    // Live POST /box and POST /access still work & emit sockets
    const liveBox = await request(baseUrl, "/api/events/box", {
      method: "POST",
      headers: deviceHeaders,
      body: JSON.stringify({ deviceId: `${TEST_DEVICE_PREFIX}live`, state: "OPEN" }),
    });
    assert.strictEqual(liveBox.status, 201);
    assert.strictEqual(liveBox.data.source, "live");

    const liveAccess = await request(baseUrl, "/api/events/access", {
      method: "POST",
      headers: deviceHeaders,
      body: JSON.stringify({ deviceId: `${TEST_DEVICE_PREFIX}live`, cardUid: "F1ACTIVE1" }),
    });
    assert.strictEqual(liveAccess.status, 201);
    assert.strictEqual(liveAccess.data.decision, "GRANTED");

    await new Promise((r) => setTimeout(r, 150));
    assert.ok(receivedBox.some((e) => e._id === liveBox.data._id));
    assert.ok(receivedAccess.some((e) => e._id === liveAccess.data._id));

    // 4. /sync auth & batch limits
    const noKeySync = await request(baseUrl, "/api/events/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "x", bootId: "b", events: [] }),
    });
    assert.strictEqual(noKeySync.status, 401);

    const tooMany = Array.from({ length: 101 }, (_, i) => ({
      seq: i + 1,
      type: "box",
      state: "OPEN",
    }));
    const overLimit = await request(baseUrl, "/api/events/sync", {
      method: "POST",
      headers: deviceHeaders,
      body: JSON.stringify({
        deviceId: `${TEST_DEVICE_PREFIX}1`,
        bootId: "b-limit",
        events: tooMany,
      }),
    });
    assert.strictEqual(overLimit.status, 400);

    // 5. Known-value gap test A: max seq 4, then [5, 6, 9] -> gap 7-8
    const devA = `${TEST_DEVICE_PREFIX}gapA`;
    const rA1 = await request(baseUrl, "/api/events/sync", {
      method: "POST",
      headers: deviceHeaders,
      body: JSON.stringify({
        deviceId: devA,
        bootId: "boot-1",
        droppedCount: 0,
        events: [
          { seq: 1, type: "box", state: "OPEN", deviceReportedAt: "2026-12-26T10:00:00Z" },
          { seq: 2, type: "access", cardUid: "F1ACTIVE1", deviceReportedAt: "bad-date" },
          { seq: 3, type: "access", cardUid: "F1DISABLED1" },
          { seq: 4, type: "box", state: "CLOSED" },
        ],
      }),
    });
    assert.strictEqual(rA1.status, 200);
    assert.strictEqual(rA1.data.savedCount, 4);

    // Verify invalid deviceReportedAt saved as null, and offline access decisions
    const devAaccess = await AccessEvent.find({ deviceId: devA }).sort({ seq: 1 });
    assert.strictEqual(devAaccess[0].deviceReportedAt, null);
    assert.strictEqual(devAaccess[0].decision, "GRANTED");
    assert.strictEqual(devAaccess[1].decision, "DENIED");
    assert.strictEqual(devAaccess[1].ownerName, "Bob");

    // Healthy batch creates NO SyncLog
    assert.strictEqual(await SyncLog.countDocuments({ deviceId: devA }), 0);

    const rA2 = await request(baseUrl, "/api/events/sync", {
      method: "POST",
      headers: deviceHeaders,
      body: JSON.stringify({
        deviceId: devA,
        bootId: "boot-1",
        droppedCount: 2,
        events: [
          { seq: 5, type: "box", state: "OPEN" },
          { seq: 6, type: "box", state: "CLOSED" },
          { seq: 9, type: "box", state: "OPEN" },
        ],
      }),
    });
    assert.strictEqual(rA2.status, 200);
    assert.strictEqual(rA2.data.savedCount, 3);
    assert.strictEqual(rA2.data.droppedCountRecorded, 2);

    const logsA = await request(baseUrl, "/api/events/sync-logs", { headers: authHeaders });
    assert.strictEqual(logsA.status, 200);
    const gapA = logsA.data.gaps.find((g) => g.deviceId === devA && g.bootId === "boot-1");
    assert.deepStrictEqual(gapA.ranges, [{ fromSeq: 7, toSeq: 8 }]);

    // 6. Known-value gap test B: new bootId starting at seq 1 -> no gap; then [5,6,7] -> no gap
    const devB = `${TEST_DEVICE_PREFIX}gapB`;
    const rB1 = await request(baseUrl, "/api/events/sync", {
      method: "POST",
      headers: deviceHeaders,
      body: JSON.stringify({
        deviceId: devB,
        bootId: "boot-new",
        events: [
          { seq: 1, type: "box", state: "OPEN" },
          { seq: 2, type: "box", state: "CLOSED" },
          { seq: 3, type: "box", state: "OPEN" },
          { seq: 4, type: "box", state: "CLOSED" },
        ],
      }),
    });
    assert.strictEqual(rB1.status, 200);
    const rB2 = await request(baseUrl, "/api/events/sync", {
      method: "POST",
      headers: deviceHeaders,
      body: JSON.stringify({
        deviceId: devB,
        bootId: "boot-new",
        events: [
          { seq: 5, type: "box", state: "OPEN" },
          { seq: 6, type: "box", state: "CLOSED" },
          { seq: 7, type: "box", state: "OPEN" },
        ],
      }),
    });
    assert.strictEqual(rB2.status, 200);
    const logsB = await request(baseUrl, "/api/events/sync-logs", { headers: authHeaders });
    assert.strictEqual(
      logsB.data.gaps.find((g) => g.deviceId === devB && g.bootId === "boot-new"),
      undefined
    );

    // 7. Out-of-order [9, 5, 6] saved as 5, 6, 9 + duplicate retry + double droppedCount prevention
    const devC = `${TEST_DEVICE_PREFIX}order`;
    const batchC = {
      deviceId: devC,
      bootId: "boot-c",
      droppedCount: 3,
      events: [
        { seq: 9, type: "box", state: "OPEN" },
        { seq: 5, type: "box", state: "CLOSED" },
        { seq: 6, type: "access", cardUid: "F1ACTIVE1" },
      ],
    };
    const rC1 = await request(baseUrl, "/api/events/sync", {
      method: "POST",
      headers: deviceHeaders,
      body: JSON.stringify(batchC),
    });
    assert.strictEqual(rC1.status, 200);
    assert.deepStrictEqual(
      rC1.data.results.map((r) => r.seq),
      [5, 6, 9]
    );

    const rC2 = await request(baseUrl, "/api/events/sync", {
      method: "POST",
      headers: deviceHeaders,
      body: JSON.stringify(batchC),
    });
    assert.strictEqual(rC2.status, 200);
    assert.strictEqual(rC2.data.savedCount, 0);
    assert.strictEqual(rC2.data.duplicateCount, 3);
    assert.strictEqual(rC2.data.droppedCountRecorded, 0);
    assert.ok(rC2.data.results.every((r) => r.status === "duplicate"));
    assert.strictEqual(await SyncLog.countDocuments({ deviceId: devC }), 1);

    // 8. Same seq twice in one batch -> second marked invalid
    const devDupInBatch = `${TEST_DEVICE_PREFIX}dupbatch`;
    const rDup = await request(baseUrl, "/api/events/sync", {
      method: "POST",
      headers: deviceHeaders,
      body: JSON.stringify({
        deviceId: devDupInBatch,
        bootId: "boot-d",
        events: [
          { seq: 1, type: "box", state: "OPEN" },
          { seq: 1, type: "box", state: "CLOSED" },
        ],
      }),
    });
    assert.strictEqual(rDup.status, 200);
    assert.strictEqual(rDup.data.savedCount, 1);
    assert.strictEqual(rDup.data.invalidCount, 1);
    assert.strictEqual(rDup.data.results[1].status, "invalid");
    assert.strictEqual(rDup.data.results[1].reason, "Duplicate seq in batch");

    // 9. Error simulation & dynamic gap healing: seq 5 saved, 6 error, 7 saved -> gap 6; retry 6 -> no gap
    const devErr = `${TEST_DEVICE_PREFIX}errheal`;
    await request(baseUrl, "/api/events/sync", {
      method: "POST",
      headers: deviceHeaders,
      body: JSON.stringify({
        deviceId: devErr,
        bootId: "boot-e",
        events: [
          { seq: 1, type: "box", state: "OPEN" },
          { seq: 2, type: "box", state: "CLOSED" },
          { seq: 3, type: "box", state: "OPEN" },
          { seq: 4, type: "box", state: "CLOSED" },
        ],
      }),
    });

    const origCreate = BoxEvent.create.bind(BoxEvent);
    BoxEvent.create = async (doc, ...rest) => {
      if (doc && doc.deviceId === devErr && doc.seq === 6) {
        throw new Error("Simulated transient DB failure");
      }
      return origCreate(doc, ...rest);
    };

    const rErr = await request(baseUrl, "/api/events/sync", {
      method: "POST",
      headers: deviceHeaders,
      body: JSON.stringify({
        deviceId: devErr,
        bootId: "boot-e",
        events: [
          { seq: 5, type: "box", state: "OPEN" },
          { seq: 6, type: "box", state: "CLOSED" },
          { seq: 7, type: "box", state: "OPEN" },
        ],
      }),
    });
    BoxEvent.create = origCreate;

    assert.strictEqual(rErr.status, 207);
    assert.strictEqual(rErr.data.savedCount, 2);
    assert.strictEqual(rErr.data.errorCount, 1);
    assert.strictEqual(
      rErr.data.results.find((r) => r.seq === 6).status,
      "error"
    );

    const logsErr1 = await request(baseUrl, "/api/events/sync-logs", { headers: authHeaders });
    const gapErr1 = logsErr1.data.gaps.find((g) => g.deviceId === devErr && g.bootId === "boot-e");
    assert.deepStrictEqual(gapErr1.ranges, [{ fromSeq: 6, toSeq: 6 }]);

    const rHeal = await request(baseUrl, "/api/events/sync", {
      method: "POST",
      headers: deviceHeaders,
      body: JSON.stringify({
        deviceId: devErr,
        bootId: "boot-e",
        events: [{ seq: 6, type: "box", state: "CLOSED" }],
      }),
    });
    assert.strictEqual(rHeal.status, 200);
    assert.strictEqual(rHeal.data.savedCount, 1);

    const logsErr2 = await request(baseUrl, "/api/events/sync-logs", { headers: authHeaders });
    assert.strictEqual(
      logsErr2.data.gaps.find((g) => g.deviceId === devErr && g.bootId === "boot-e"),
      undefined
    );

    // 10. Short-lived JWT auto-disconnects on expiry
    const shortJwt = jwt.sign(
      { id: "u1", username: TEST_USER, role: "admin" },
      process.env.JWT_SECRET,
      { expiresIn: 1 }
    );
    const shortSock = await connectSocket(baseUrl, shortJwt);
    const expiredNotice = await new Promise((resolve) => {
      let gotExpired = false;
      shortSock.on("auth_expired", () => {
        gotExpired = true;
      });
      shortSock.on("disconnect", () => resolve(gotExpired));
      setTimeout(() => resolve(false), 3000);
    });
    assert.strictEqual(expiredNotice, true);
    shortSock.close();

    // 11. Baseline: Files register, verify (MATCH), delete
    const fd = new FormData();
    fd.append("file", new Blob(["hello evidence"]), "f1-test-evidence.txt");
    const fReg = await fetch(baseUrl + "/api/files/register", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
    assert.strictEqual(fReg.status, 201);
    const fRegData = await fReg.json();

    const fdVerify = new FormData();
    fdVerify.append("file", new Blob(["hello evidence"]), "f1-test-evidence.txt");
    const fVer = await fetch(baseUrl + `/api/files/${fRegData._id}/verify`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: fdVerify,
    });
    assert.strictEqual(fVer.status, 201);
    const fVerData = await fVer.json();
    assert.strictEqual(fVerData.result, "MATCH");

    const fDel = await request(baseUrl, `/api/files/${fRegData._id}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    assert.strictEqual(fDel.status, 200);

    socket.close();
    console.log("ALL FEATURE 1 TESTS PASSED");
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
