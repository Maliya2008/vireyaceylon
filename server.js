import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;
const HOST = "0.0.0.0";

const BLOCKED_STATIC = new Set([
  "/server.js",
  "/build.js",
  "/wrangler.json",
  "/package.json",
  "/package-lock.json",
  "/bun.lock",
  "/eslint.config.js",
  "/firestore.rules",
  "/firebase-blueprint.json",
  "/security_spec.md",
]);

app.use((req, res, next) => {
  if (BLOCKED_STATIC.has(req.path)) {
    return res.status(404).end();
  }
  next();
});

app.use(express.json({ limit: "1mb" }));
app.use(
  "/vendor/gsap",
  express.static(path.join(__dirname, "node_modules/gsap/dist"))
);
app.use(
  "/vendor/lenis",
  express.static(path.join(__dirname, "node_modules/lenis/dist"))
);
app.use(express.static(__dirname));

let cmsStore = null;

app.get("/api/cms", (_req, res) => {
  if (!cmsStore) return res.status(204).end();
  res.json(cmsStore);
});

app.put("/api/cms", (req, res) => {
  if (!req.body || typeof req.body !== "object") {
    return res.status(400).json({ error: "Invalid payload" });
  }
  cmsStore = req.body;
  res.json({ ok: true });
});

app.get(["/admin", "/admin/"], (_req, res) => {
  res.sendFile(path.join(__dirname, "admin.html"));
});

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "vireyaceylon.html"));
});

app.use((_req, res) => {
  res.sendFile(path.join(__dirname, "vireyaceylon.html"));
});

app.listen(PORT, HOST, () => {
  console.log(`Server listening on http://${HOST}:${PORT}`);
});
