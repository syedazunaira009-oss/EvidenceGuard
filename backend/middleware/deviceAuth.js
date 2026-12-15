module.exports = function deviceAuth(req, res, next) {
  const key = req.header("x-api-key");
  if (!key || key !== process.env.DEVICE_API_KEY) {
    return res.status(401).json({ error: "Unauthorized device" });
  }
  next();
};