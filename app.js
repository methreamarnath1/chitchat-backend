require("express-async-errors"); // lets async route handlers pass errors to the error middleware

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const path = require("path");
const config = require("./config");
const routes = require("./routes");
const { notFound, errorHandler } = require("./middleware/errorHandler");

const app = express();

app.disable("x-powered-by");
app.set("trust proxy", 1); // correct client IPs behind Render/Railway/Vercel proxies

app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(
  cors({
    origin: config.clientUrls,
    credentials: true,
  }),
);
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: false, limit: "100kb" }));

// Public images only (avatars and group pictures). Chat attachments are served via /api/media.
app.use(
  "/uploads/images",
  express.static(path.join(config.uploadDir, "images"), {
    dotfiles: "deny",
    index: false,
    maxAge: "7d",
  }),
);

app.use("/api", routes);
app.use(notFound);
app.use(errorHandler);

module.exports = app;
