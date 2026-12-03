const express = require("express");
const helmet = require("helmet");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const Database = require("better-sqlite3");

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(path.join(DATA_DIR, "wa-connect.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  direction TEXT NOT NULL CHECK(direction IN ('in','out')),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, id);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "32kb" }));
app.use(express.static(path.join(__dirname, "public")));

const appPassword = process.env.APP_PASSWORD;
const sessions = new Map();
function auth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token || !sessions.has(token)) return res.status(401).json({ error: "Authentification requise" });
  next();
}
app.post("/api/login", (req, res) => {
  if (!appPassword) return res.status(503).json({ error: "Configure APP_PASSWORD dans Render." });
  const supplied = String(req.body.password || "");
  const a = Buffer.from(supplied), b = Buffer.from(appPassword);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: "Mot de passe incorrect" });
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, Date.now());
  res.json({ token });
});
app.post("/api/logout", auth, (req,res) => {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  sessions.delete(token); res.json({ ok: true });
});
app.get("/api/health", (_req,res) => res.json({ ok: true, app: "WA Connect", whatsapp: "not-connected" }));
app.get("/api/status", auth, (_req,res) => res.json({
  mode: "prototype",
  whatsapp: { connected: false, method: "none", note: "WhatsApp personnel non connecté. Aucun message WhatsApp n'est importé." }
}));
app.get("/api/conversations", auth, (_req,res) => {
  const rows = db.prepare(`
    SELECT m.conversation_id, m.contact_name, m.body AS last_message, m.created_at,
      (SELECT COUNT(*) FROM messages x WHERE x.conversation_id=m.conversation_id AND x.direction='in') AS received_count
    FROM messages m
    WHERE m.id=(SELECT MAX(y.id) FROM messages y WHERE y.conversation_id=m.conversation_id)
    ORDER BY m.id DESC
  `).all();
  res.json(rows);
});
app.get("/api/messages/:id", auth, (req,res) => {
  res.json(db.prepare("SELECT * FROM messages WHERE conversation_id=? ORDER BY id ASC").all(req.params.id));
});
app.post("/api/messages/:id", auth, (req,res) => {
  const body = String(req.body.body || "").trim();
  const contact = String(req.body.contactName || "Contact").trim().slice(0,80);
  if (!body || body.length > 4000) return res.status(400).json({ error: "Message vide ou trop long." });
  const result = db.prepare("INSERT INTO messages(conversation_id,contact_name,direction,body) VALUES(?,?,?,?)")
    .run(String(req.params.id).slice(0,120), contact, "out", body);
  res.status(201).json(db.prepare("SELECT * FROM messages WHERE id=?").get(result.lastInsertRowid));
});
// Démonstration explicite : ces messages sont locaux, pas reçus de WhatsApp.
app.post("/api/demo", auth, (_req,res) => {
  const id = "demo-contact";
  db.prepare("INSERT INTO messages(conversation_id,contact_name,direction,body) VALUES(?,?,?,?)")
    .run(id, "Contact de démonstration", "in", "Ceci est un message de démonstration, pas un message WhatsApp.");
  res.json({ ok: true });
});
app.get("*", (_req,res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.listen(PORT, "0.0.0.0", () => console.log(`WA Connect écoute sur ${PORT}`));
