const mongoose = require("mongoose");
const app = require("./app");

const PORT = process.env.PORT || 4000;
const MONGODB_URI = process.env.MONGODB_URI;

async function start() {
  if (!MONGODB_URI) throw new Error("MONGODB_URI is missing. Add it to server/.env");
  if (!process.env.WEB_URL) throw new Error("WEB_URL is missing. Add it to server/.env");
  if (!process.env.CODE_SECRET) throw new Error("CODE_SECRET is missing. Add it to server/.env");

  // The live site must be able to send emails and use Google sign-in.
  if (process.env.NODE_ENV === "production") {
    if (!process.env.RESEND_API_KEY) throw new Error("RESEND_API_KEY is missing. Add it on Render");
    if (!process.env.EMAIL_FROM) throw new Error("EMAIL_FROM is missing. Add it on Render");
    if (!process.env.GOOGLE_CLIENT_ID) throw new Error("GOOGLE_CLIENT_ID is missing. Add it on Render");
    if (!process.env.GOOGLE_CLIENT_SECRET) throw new Error("GOOGLE_CLIENT_SECRET is missing. Add it on Render");
    // Without it, everybody could use the API directly and go around the limits.
    if (!process.env.PROXY_SECRET) throw new Error("PROXY_SECRET is missing. Add it on Render");
    if (process.env.PROXY_SECRET.length < 32) {
      throw new Error("PROXY_SECRET is too short. It needs at least 32 characters");
    }
  }

  await mongoose.connect(MONGODB_URI);
  console.log("MongoDB connected");

    // Express gives the error here, for example when another program already uses this port.
  app.listen(PORT, (error) => {
    if (error) {
      console.error("Server did not start:", error.message);
      process.exit(1);
    }
    console.log(`API running on port ${PORT}`);
  });
}

start().catch((error) => {
  console.error("Server did not start:", error.message);
  process.exit(1);
});