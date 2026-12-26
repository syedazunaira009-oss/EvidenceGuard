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
const authRouter = require("../routes/auth");
const User = require("../models/User");
const LoginAttempt = require("../models/LoginAttempt");

const TEST_USERS = [
  "test_f2_user1",
  "test_f2_user2",
  "test_f2_concurrent",
  "test_f2_expired",
];
const UNKNOWN_USER = "test_f2_unknown_xyz";
const TEST_PASS = "TestPass123!";

async function postLogin(baseUrl, username, password) {
  const res = await fetch(baseUrl + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  const data = await res.json();
  return { status: res.status, data };
}

async function cleanupTestData() {
  await Promise.all([
    User.deleteMany({ username: { $in: TEST_USERS } }),
    LoginAttempt.deleteMany({ username: { $in: [...TEST_USERS, UNKNOWN_USER] } }),
  ]);
}

async function run() {
  // 1. Known-value time math tests
  const baseNow = 1700000000000;
  const { remainingLockMinutes } = authRouter;
  assert.strictEqual(remainingLockMinutes(new Date(baseNow + 5 * 60 * 1000), baseNow), 5);
  assert.strictEqual(
    remainingLockMinutes(new Date(baseNow + (4 * 60 + 1) * 1000), baseNow),
    5
  );
  assert.strictEqual(remainingLockMinutes(new Date(baseNow + 60 * 1000), baseNow), 1);
  assert.strictEqual(remainingLockMinutes(new Date(baseNow + 1000), baseNow), 1);
  assert.strictEqual(remainingLockMinutes(new Date(baseNow), baseNow), 0);
  assert.strictEqual(remainingLockMinutes(new Date(baseNow - 1000), baseNow), 0);

  await mongoose.connect(process.env.MONGODB_URI);
  await cleanupTestData();

  const passwordHash = await bcrypt.hash(TEST_PASS, 10);
  await User.insertMany(
    TEST_USERS.map((u) => ({ username: u, passwordHash, role: "admin" }))
  );

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 2. Input validation limits (400 before touching LoginAttempt)
    const badUser = await postLogin(baseUrl, "a".repeat(65), TEST_PASS);
    assert.strictEqual(badUser.status, 400);
    assert.strictEqual(await LoginAttempt.findOne({ username: "a".repeat(65) }), null);

    const badPass = await postLogin(baseUrl, "test_f2_user1", "p".repeat(129));
    assert.strictEqual(badPass.status, 400);
    assert.strictEqual(await LoginAttempt.findOne({ username: "test_f2_user1" }), null);

    // 3. 3-failure lockout + lockedUntil timestamp accuracy (5 min +/- 1s) + correct password blocked
    const r1 = await postLogin(baseUrl, "test_f2_user1", "wrong1");
    assert.strictEqual(r1.status, 401);
    assert.strictEqual(r1.data.error, "Invalid username or password");

    const r2 = await postLogin(baseUrl, "test_f2_user1", "wrong2");
    assert.strictEqual(r2.status, 401);
    assert.strictEqual(r2.data.error, "Invalid username or password");

    const before3rd = Date.now();
    const r3 = await postLogin(baseUrl, "test_f2_user1", "wrong3");
    const after3rd = Date.now();
    assert.strictEqual(r3.status, 429);
    assert.ok(r3.data.error.includes("5 minute(s)"));

    const attempt1 = await LoginAttempt.findOne({ username: "test_f2_user1" });
    assert.strictEqual(attempt1.failedCount, 3);
    const lockedMs = attempt1.lockedUntil.getTime();
    assert.ok(lockedMs >= before3rd + 5 * 60 * 1000 - 1000);
    assert.ok(lockedMs <= after3rd + 5 * 60 * 1000 + 1000);

    // Correct password while locked must be blocked and not extend lock or change count
    const rBlocked = await postLogin(baseUrl, "test_f2_user1", TEST_PASS);
    assert.strictEqual(rBlocked.status, 429);

    const rExtraFail = await postLogin(baseUrl, "test_f2_user1", "wrong4");
    assert.strictEqual(rExtraFail.status, 429);
    const attempt1After = await LoginAttempt.findOne({ username: "test_f2_user1" });
    assert.strictEqual(attempt1After.failedCount, 3);
    assert.strictEqual(attempt1After.lockedUntil.getTime(), lockedMs);

    // 4. Unknown username behaves identically (1, 2 -> 401; 3 -> 429)
    const u1 = await postLogin(baseUrl, UNKNOWN_USER, "wrong1");
    const u2 = await postLogin(baseUrl, UNKNOWN_USER, "wrong2");
    const u3 = await postLogin(baseUrl, UNKNOWN_USER, "wrong3");
    assert.strictEqual(u1.status, 401);
    assert.strictEqual(u2.status, 401);
    assert.strictEqual(u3.status, 429);

    // 5. Successful login after 2 failures resets counter
    await postLogin(baseUrl, "test_f2_user2", "wrong1");
    await postLogin(baseUrl, "test_f2_user2", "wrong2");
    const ok2 = await postLogin(baseUrl, "test_f2_user2", TEST_PASS);
    assert.strictEqual(ok2.status, 200);
    assert.ok(ok2.data.token);
    const attempt2 = await LoginAttempt.findOne({ username: "test_f2_user2" });
    assert.strictEqual(attempt2.failedCount, 0);
    assert.strictEqual(attempt2.lockedUntil, null);

    // 2 more failures after reset still 401 (not locked yet)
    assert.strictEqual((await postLogin(baseUrl, "test_f2_user2", "w1")).status, 401);
    assert.strictEqual((await postLogin(baseUrl, "test_f2_user2", "w2")).status, 401);

    // 6. Expired lock allows login and resets
    await LoginAttempt.create({
      username: "test_f2_expired",
      failedCount: 3,
      lockedUntil: new Date(Date.now() - 1000),
    });
    const rExp = await postLogin(baseUrl, "test_f2_expired", TEST_PASS);
    assert.strictEqual(rExp.status, 200);
    const attemptExp = await LoginAttempt.findOne({ username: "test_f2_expired" });
    assert.strictEqual(attemptExp.failedCount, 0);
    assert.strictEqual(attemptExp.lockedUntil, null);

    // 7. Concurrency test: 5 simultaneous wrong passwords -> 2x401, 3x429, failedCount === 3, lockedUntil not extended
    const results = await Promise.all([
      postLogin(baseUrl, "test_f2_concurrent", "w1"),
      postLogin(baseUrl, "test_f2_concurrent", "w2"),
      postLogin(baseUrl, "test_f2_concurrent", "w3"),
      postLogin(baseUrl, "test_f2_concurrent", "w4"),
      postLogin(baseUrl, "test_f2_concurrent", "w5"),
    ]);
    const c401 = results.filter((r) => r.status === 401).length;
    const c429 = results.filter((r) => r.status === 429).length;
    assert.strictEqual(c401, 2);
    assert.strictEqual(c429, 3);
    const attemptConc = await LoginAttempt.findOne({ username: "test_f2_concurrent" });
    assert.strictEqual(attemptConc.failedCount, 3);
    assert.ok(attemptConc.lockedUntil instanceof Date);

    console.log("ALL FEATURE 2 TESTS PASSED");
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
