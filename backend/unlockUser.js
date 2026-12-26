require("dotenv").config();
const mongoose = require("mongoose");
const LoginAttempt = require("./models/LoginAttempt");

const [username] = process.argv.slice(2);

async function main() {
  if (!username || !username.trim()) {
    console.log("Usage: node unlockUser.js <username>");
    process.exit(1);
  }
  const normalized = username.trim().toLowerCase();
  await mongoose.connect(process.env.MONGODB_URI);
  await LoginAttempt.findOneAndUpdate(
    { username: normalized },
    { failedCount: 0, lockedUntil: null }
  );
  console.log(`Unlock completed for "${normalized}".`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error("Failed:", err.message);
  process.exit(1);
});
