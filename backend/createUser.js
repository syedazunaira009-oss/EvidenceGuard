require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("./models/User");

const [username, password, role] = process.argv.slice(2);

async function main() {
  const trimmedUser = typeof username === "string" ? username.trim().toLowerCase() : "";
  if (
    !trimmedUser ||
    trimmedUser.length > 64 ||
    !password ||
    password.length < 8 ||
    password.length > 128 ||
    !["admin", "viewer"].includes(role)
  ) {
    console.log(
      "Usage: node createUser.js <username (1-64 chars)> <password (8-128 chars)> <admin|viewer>"
    );
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI);
  const passwordHash = await bcrypt.hash(password, 12);
  await User.findOneAndUpdate(
    { username: trimmedUser },
    { passwordHash, role },
    { upsert: true }
  );
  console.log(`User "${trimmedUser}" saved with role "${role}".`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error("Failed:", err.message);
  process.exit(1);
});
