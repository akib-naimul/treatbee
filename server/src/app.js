const express = require("express");
const cookieParser = require("cookie-parser");
const healthRoutes = require("./routes/health");
const authRoutes = require("./routes/auth");
const groupRoutes = require("./routes/groups");
const activityRoutes = require("./routes/activity");
const joinRoutes = require("./routes/join");
const checkProxy = require("./middleware/checkProxy");
const checkOrigin = require("./middleware/checkOrigin");
const { notFound, handleError } = require("./middleware/errors");

const app = express();

app.disable("x-powered-by"); // do not tell visitors which framework we use
app.use(checkProxy); // on the live site, only our website can use the API
app.use(checkOrigin); // block changes that come from other websites
app.use(express.json()); // read JSON sent by the browser
app.use(cookieParser()); // read cookies into req.cookies

app.use("/api", healthRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/groups", groupRoutes);
app.use("/api/activity", activityRoutes);
app.use("/api/join", joinRoutes);

// These two must stay last.
app.use(notFound);
app.use(handleError);

module.exports = app;
