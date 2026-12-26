require("dotenv").config();
const mongoose = require("mongoose");
const User = require("./models/User");

async function main() {
  await mongoose.connect(process.env.MONGODB_URI);
  const res = await User.updateMany(
    { $or: [{ role: { $exists: false } }, { role: null }] },
    { $set: { role: "admin" } }
  );
  console.log(`Migration complete. Updated ${res.modifiedCount} user(s) to "admin".`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error("Migration failed:", err.message);
  process.exit(1);
});
