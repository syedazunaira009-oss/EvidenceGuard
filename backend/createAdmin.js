require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("./models/User");

const [username, password] = process.argv.slice(2);

async function main() {
  if (!username || !password || password.length < 8) {
    console.log("Usage: node createAdmin.js <username> <password (min 8 characters)>");
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI);
  const passwordHash = await bcrypt.hash(password, 12);
  await User.findOneAndUpdate(
  { username: username.toLowerCase() },
  { passwordHash, role: "admin" },
  { upsert: true }
);
console.log(`Admin user "${username}" saved.`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error("Failed:", err.message);
  process.exit(1);
});