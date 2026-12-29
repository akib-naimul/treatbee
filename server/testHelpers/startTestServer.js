const { before, beforeEach, after } = require("node:test");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server");

const WEB_URL = "http://localhost:3000";
process.env.WEB_URL = WEB_URL; // checkOrigin compares with this
process.env.CODE_SECRET = "only-for-tests";
delete process.env.RESEND_API_KEY; // tests must never send a real email
delete process.env.PROXY_SECRET; // the tests of the limits set their own

const app = require("../src/app");
const RateLimit = require("../src/models/RateLimit");
const User = require("../src/models/User");
const { createSession } = require("../src/services/sessions");
const { COOKIE_NAME } = require("../src/lib/sessionCookie");

// Call this once at the top of a test file. It starts the app and a database
// before the tests, and stops both after them.
function startTestServer() {
  const testServer = { address: "" }; // the address is set when the app starts
  // Only used when TEST_MONGODB_URI is not set. That address must be a replica set too.
  let memoryServer;
  let server;

  before(async () => {
    let uri = process.env.TEST_MONGODB_URI;
    if (!uri) {
      // Transactions work only in a replica set. One node is enough for tests.
      memoryServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
      uri = memoryServer.getUri();
    }

    // Always use a new database name, so we can never delete real data.
    const dbName = `treatbee-test-${crypto.randomBytes(4).toString("hex")}`;
    await mongoose.connect(uri, { dbName });

    // Wait until every model has its unique indexes.
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));

    // Port 0 means: pick any free port.
    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", resolve);
    });
    testServer.address = `http://127.0.0.1:${server.address().port}`;
  });

  // All requests come from the same address, so every test starts with empty counts.
  beforeEach(() => RateLimit.deleteMany());

  after(async () => {
    if (server) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    if (memoryServer) await memoryServer.stop();
  });

  return testServer;
}

// Make a new user who is signed in. Every user gets a different email.
// Gives back the user and the cookie to send. `fields` replaces some of the fields.
let count = 0;
async function signInTestUser(fields = {}) {
  count += 1;
  const user = await User.create({
    name: "Nusrat Jahan",
    email: `user${count}@example.com`,
    ...fields,
  });
  const token = await createSession(user._id);
  return { user, cookie: `${COOKIE_NAME}=${token}` };
}

module.exports = { startTestServer, signInTestUser, WEB_URL };
