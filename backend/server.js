require("dotenv").config();
const http = require("http");
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { Server } = require("socket.io");
const auth = require("./middleware/auth");
const requireRole = require("./middleware/requireRole");

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 5000;

const io = new Server(server, {
  cors: {
    origin: "http://localhost:5173",
    methods: ["GET", "POST"],
  },
});

io.use((socket, next) => {
  const token = socket.handshake.auth && socket.handshake.auth.token;
  if (!token || typeof token !== "string") {
    return next(new Error("Login required"));
  }
  try {
    socket.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    return next(new Error("Invalid or expired token"));
  }
});

io.on("connection", (socket) => {
  const expMs =
    socket.user && typeof socket.user.exp === "number"
      ? socket.user.exp * 1000 - Date.now()
      : null;
  if (expMs !== null) {
    if (expMs <= 0) {
      socket.emit("auth_expired");
      socket.disconnect(true);
      return;
    }
    const timer = setTimeout(() => {
      socket.emit("auth_expired");
      socket.disconnect(true);
    }, Math.min(expMs, 2147483647));
    socket.on("disconnect", () => clearTimeout(timer));
  }
});

app.set("io", io);

app.use(cors());
app.use(express.json());

app.use("/api/auth", require("./routes/auth"));
app.use("/api/events", require("./routes/events"));
app.use("/api/cards", auth, require("./routes/cards"));
app.use("/api/files", auth, require("./routes/files"));
app.use("/api/users", auth, requireRole("admin"), require("./routes/users"));
app.use("/api/audit", auth, requireRole("admin"), require("./routes/audit"));

app.get("/", (req, res) => {
  res.send("EvidenceGuard backend is running. Try /api/health");
});

app.get("/api/health", (req, res) => {
  const dbStates = ["disconnected", "connected", "connecting", "disconnecting"];
  res.json({
    status: "ok",
    project: "EvidenceGuard",
    database: dbStates[mongoose.connection.readyState],
    serverTime: new Date().toISOString(),
  });
});

if (require.main === module) {
  mongoose
    .connect(process.env.MONGODB_URI)
    .then(() => {
      console.log("MongoDB connected");
      server.listen(PORT, () => {
        console.log(`EvidenceGuard backend running on http://localhost:${PORT}`);
      });
    })
    .catch((err) => {
      console.error("MongoDB connection failed:", err.message);
      process.exit(1);
    });
}

module.exports = { app, server, io };
