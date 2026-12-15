const jwt = require("jsonwebtoken");

module.exports = function auth(req, res, next) {
  const [type, token] = (req.header("authorization") || "").split(" ");
  if (type !== "Bearer" || !token) {
    return res.status(401).json({ error: "Login required" });
  }
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
};