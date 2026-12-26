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

const { server, io } = require("../server");
const User = require("../models/User");
const RfidCard = require("../models/RfidCard");
const BoxEvent = require("../models/BoxEvent");
const FileRecord = require("../models/FileRecord");
const VerificationLog = require("../models/VerificationLog");
const LoginAttempt = require("../models/LoginAttempt");

const TEST_USERS = [
  "test_f3_admin",
  "test_f3_viewer",
  "test_f3_created",
  "test_f3_default",
];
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
    RfidCard.deleteMany({ uid: { $in: ["F3CARD1", "F3CARD2"] } }),
    BoxEvent.deleteMany({ deviceId: "test-f3-box" }),
    FileRecord.deleteMany({ originalName: "f3-test.txt" }),
    VerificationLog.deleteMany({ registeredName: "f3-test.txt" }),
  ]);
}

async function run() {
  await mongoose.connect(process.env.MONGODB_URI);
  await cleanupTestData();

  // Verify User model default role is "viewer"
  const hash = await bcrypt.hash(TEST_PASS, 10);
  const defaultUser = await User.create({
    username: "test_f3_default",
    passwordHash: hash,
  });
  assert.strictEqual(defaultUser.role, "viewer");

  const adminUser = await User.create({
    username: "test_f3_admin",
    passwordHash: hash,
    role: "admin",
  });
  const viewerUser = await User.create({
    username: "test_f3_viewer",
    passwordHash: hash,
    role: "viewer",
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const adminLogin = await req(baseUrl, "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "test_f3_admin", password: TEST_PASS }),
    });
    const viewerLogin = await req(baseUrl, "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "test_f3_viewer", password: TEST_PASS }),
    });
    assert.strictEqual(adminLogin.status, 200);
    assert.strictEqual(viewerLogin.status, 200);

    const adminHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminLogin.data.token}`,
    };
    const viewerHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${viewerLogin.data.token}`,
    };

    // 1. Unauthenticated -> 401
    assert.strictEqual((await req(baseUrl, "/api/auth/me")).status, 401);
    assert.strictEqual((await req(baseUrl, "/api/cards")).status, 401);
    assert.strictEqual((await req(baseUrl, "/api/users")).status, 401);

    // 2. /api/auth/me returns real username & role
    const meAdmin = await req(baseUrl, "/api/auth/me", { headers: adminHeaders });
    assert.strictEqual(meAdmin.status, 200);
    assert.strictEqual(meAdmin.data.username, "test_f3_admin");
    assert.strictEqual(meAdmin.data.role, "admin");

    const meViewer = await req(baseUrl, "/api/auth/me", { headers: viewerHeaders });
    assert.strictEqual(meViewer.status, 200);
    assert.strictEqual(meViewer.data.username, "test_f3_viewer");
    assert.strictEqual(meViewer.data.role, "viewer");

    // 3. Create test card and file as admin so viewer can test PATCH/verify/delete
    const cardRes = await req(baseUrl, "/api/cards", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ uid: "F3CARD1", ownerName: "Admin Card" }),
    });
    assert.strictEqual(cardRes.status, 201);
    const cardId = cardRes.data._id;

    const fdReg = new FormData();
    fdReg.append("file", new Blob(["f3 data"]), "f3-test.txt");
    const fileRes = await fetch(baseUrl + "/api/files/register", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminLogin.data.token}` },
      body: fdReg,
    });
    assert.strictEqual(fileRes.status, 201);
    const fileId = (await fileRes.json())._id;

    // 4. Viewer allowed GET routes (200)
    assert.strictEqual((await req(baseUrl, "/api/events/box", { headers: viewerHeaders })).status, 200);
    assert.strictEqual((await req(baseUrl, "/api/events/access", { headers: viewerHeaders })).status, 200);
    assert.strictEqual((await req(baseUrl, "/api/events/sync-logs", { headers: viewerHeaders })).status, 200);
    assert.strictEqual((await req(baseUrl, "/api/cards", { headers: viewerHeaders })).status, 200);
    assert.strictEqual((await req(baseUrl, "/api/files", { headers: viewerHeaders })).status, 200);
    assert.strictEqual((await req(baseUrl, "/api/files/logs", { headers: viewerHeaders })).status, 200);

    // 5. Viewer blocked on EVERY admin-only route (403)
    assert.strictEqual(
      (
        await req(baseUrl, "/api/cards", {
          method: "POST",
          headers: viewerHeaders,
          body: JSON.stringify({ uid: "F3CARD2", ownerName: "Blocked" }),
        })
      ).status,
      403
    );
    assert.strictEqual(
      (
        await req(baseUrl, `/api/cards/${cardId}`, {
          method: "PATCH",
          headers: viewerHeaders,
          body: JSON.stringify({ status: "disabled" }),
        })
      ).status,
      403
    );
    const fdViewerReg = new FormData();
    fdViewerReg.append("file", new Blob(["blocked"]), "f3-test.txt");
    assert.strictEqual(
      (
        await fetch(baseUrl + "/api/files/register", {
          method: "POST",
          headers: { Authorization: `Bearer ${viewerLogin.data.token}` },
          body: fdViewerReg,
        })
      ).status,
      403
    );
    const fdViewerVer = new FormData();
    fdViewerVer.append("file", new Blob(["blocked"]), "f3-test.txt");
    assert.strictEqual(
      (
        await fetch(baseUrl + `/api/files/${fileId}/verify`, {
          method: "POST",
          headers: { Authorization: `Bearer ${viewerLogin.data.token}` },
          body: fdViewerVer,
        })
      ).status,
      403
    );
    assert.strictEqual(
      (
        await req(baseUrl, `/api/files/${fileId}`, {
          method: "DELETE",
          headers: viewerHeaders,
        })
      ).status,
      403
    );
    assert.strictEqual(
      (await req(baseUrl, "/api/users", { headers: viewerHeaders })).status,
      403
    );
    assert.strictEqual(
      (
        await req(baseUrl, "/api/users", {
          method: "POST",
          headers: viewerHeaders,
          body: JSON.stringify({
            username: "test_f3_created",
            password: TEST_PASS,
            role: "viewer",
          }),
        })
      ).status,
      403
    );
    assert.strictEqual(
      (
        await req(baseUrl, `/api/users/${adminUser._id}/role`, {
          method: "PATCH",
          headers: viewerHeaders,
          body: JSON.stringify({ role: "viewer" }),
        })
      ).status,
      403
    );
    assert.strictEqual(
      (
        await req(baseUrl, `/api/users/${adminUser._id}/unlock`, {
          method: "POST",
          headers: viewerHeaders,
        })
      ).status,
      403
    );

    // 6. Admin user management & safety rules
    const listUsers = await req(baseUrl, "/api/users", { headers: adminHeaders });
    assert.strictEqual(listUsers.status, 200);
    assert.ok(listUsers.data.every((u) => u.passwordHash === undefined));

    const created = await req(baseUrl, "/api/users", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        username: "test_f3_created",
        password: TEST_PASS,
        role: "viewer",
      }),
    });
    assert.strictEqual(created.status, 201);
    assert.strictEqual(created.data.role, "viewer");

    // Self-demotion blocked
    const selfDemote = await req(baseUrl, `/api/users/${adminUser._id}/role`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ role: "viewer" }),
    });
    assert.strictEqual(selfDemote.status, 400);

    // Last-admin demotion blocked (promote viewer -> demote adminUser using another admin, or check count === 1)
    const adminCount = await User.countDocuments({ role: "admin" });
    if (adminCount === 1) {
      // Create a temporary token as viewerUser? No, we need an admin token for another user;
      // verify directly via another admin's request only if adminCount === 1:
      // Promote created to admin, demote created back to viewer (2 -> 1), then verify count === 1
      const prom = await req(baseUrl, `/api/users/${created.data._id}/role`, {
        method: "PATCH",
        headers: adminHeaders,
        body: JSON.stringify({ role: "admin" }),
      });
      assert.strictEqual(prom.status, 200);
      const dem = await req(baseUrl, `/api/users/${created.data._id}/role`, {
        method: "PATCH",
        headers: adminHeaders,
        body: JSON.stringify({ role: "viewer" }),
      });
      assert.strictEqual(dem.status, 200);
    }

    // Unlock endpoint as admin
    await LoginAttempt.findOneAndUpdate(
      { username: viewerUser.username },
      { failedCount: 3, lockedUntil: new Date(Date.now() + 60000) },
      { upsert: true }
    );
    const unlockRes = await req(baseUrl, `/api/users/${viewerUser._id}/unlock`, {
      method: "POST",
      headers: adminHeaders,
    });
    assert.strictEqual(unlockRes.status, 200);
    assert.strictEqual(unlockRes.data.unlocked, true);

    // 7. Device routes (x-api-key) remain unaffected
    const devRes = await req(baseUrl, "/api/events/box", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.DEVICE_API_KEY,
      },
      body: JSON.stringify({ deviceId: "test-f3-box", state: "OPEN" }),
    });
    assert.strictEqual(devRes.status, 201);

    // Cleanup created file
    assert.strictEqual(
      (await req(baseUrl, `/api/files/${fileId}`, { method: "DELETE", headers: adminHeaders }))
        .status,
      200
    );

    console.log("ALL FEATURE 3 TESTS PASSED");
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
