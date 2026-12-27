const express = require("express");
const healthRoutes = require("./routes/health");

const app = express();

app.disable("x-powered-by"); // do not tell visitors which framework we use
app.use(express.json()); // read JSON sent by the browser

app.use("/api", healthRoutes);

// No route matched.
app.use((req, res) => {
  res.status(404).json({ error: { code: "NOT_FOUND", message: "This address does not exist." } });
});

module.exports = app;