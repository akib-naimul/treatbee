const { before, after } = require("node:test");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const WEB_URL = "http://localhost:3000";
process.env.WEB_URL = WEB_URL; // checkOrigin compares with this
process.env.CODE_SECRET = "only-for-tests";
delete process.env.RESEND_API_KEY; // tests must never send a real email

const app = require("../src/app");

// Call this once at the top of a test file. It starts the app and a database
// before the tests, and stops both after them.
function startTestServer() {
  const testServer = { address: "" }; // the address is set when the app starts
  let memoryServer; // only used when TEST_MONGODB_URI is not set
  let server;

  before(async () => {
    let uri = process.env.TEST_MONGODB_URI;
    if (!uri) {
      memoryServer = await MongoMemoryServer.create();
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

module.exports = { startTestServer, WEB_URL };
