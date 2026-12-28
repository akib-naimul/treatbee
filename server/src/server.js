const mongoose = require("mongoose");
const app = require("./app");

const PORT = process.env.PORT || 4000;
const MONGODB_URI = process.env.MONGODB_URI;

async function start() {
  if (!MONGODB_URI) throw new Error("MONGODB_URI is missing. Add it to server/.env");
  if (!process.env.WEB_URL) throw new Error("WEB_URL is missing. Add it to server/.env");

  await mongoose.connect(MONGODB_URI);
  console.log("MongoDB connected");

  app.listen(PORT, () => console.log(`API running on port ${PORT}`));
}

start().catch((error) => {
  console.error("Server did not start:", error.message);
  process.exit(1);
});