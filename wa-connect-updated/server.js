import express from "express";
import helmet from "helmet";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import makeWASocket, { Browsers, DisconnectReason, useMultiFileAuthState } from "@whiskeysockets/baileys";
import pino from "pino";
import QRCode from "qrcode";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const AUTH_DIR = path.join(DATA_DIR, "whatsapp-auth");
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
const messageColumns = db.prepare("PRAGMA table_info(messages)").all().map(c => c.name);
if (!messageColumns.includes("wa_message_id")) db.exec("ALTER TABLE messages ADD COLUMN wa_message_id TEXT");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_wa_id ON messages(wa_message_id) WHERE wa_message_id IS NOT NULL");

const insertMessage = db.prepare(`
  INSERT OR IGNORE INTO messages(conversation_id, contact_name, direction, body, created_at, wa_message_id)
  VALUES (?, ?, ?, ?, ?, ?)
`);
const appPassword = process.env.APP_PASSWORD;
const sessions = new Map();
let waSocket = null;
let waState = "disconnected";
let waQr = null;
let waLastError = null;
let reconnectTimer = null;
let reconnectAllowed = true;
let connecting = false;

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "32kb" }));
app.use(express.static(path.join(__dirname, "public")));

function auth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token || !sessions.has(token)) return res.status(401).json({ error: "Authentification requise" });
  next();
}

function messageText(message) {
  const m = message?.message;
  if (!m) return "";
  return m.conversation
    || m.extendedTextMessage?.text
    || m.imageMessage?.caption
    || m.videoMessage?.caption
    || m.documentMessage?.caption
    || m.buttonsResponseMessage?.selectedDisplayText
    || m.listResponseMessage?.title
    || "";
}

async function startWhatsApp() {
  if (connecting || waSocket) return;
  connecting = true;
  reconnectAllowed = true;
  waState = "connecting";
  waLastError = null;
  try {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const sock = makeWASocket({
      auth: state,
      logger: pino({ level: "silent" }),
      browser: Browsers.macOS("WA Connect"),
      markOnlineOnConnect: false,
      syncFullHistory: false
    });
    waSocket = sock;
    sock.ev.on("creds.update", saveCreds);
    sock.ev.on("connection.update", async (update) => {
      if (update.qr) {
        try {
          waQr = await QRCode.toDataURL(update.qr, { margin: 1, width: 280 });
          waState = "awaiting_scan";
        } catch {
          waLastError = "Impossible de générer le QR code.";
        }
      }
      if (update.connection === "open") {
        waState = "connected";
        waQr = null;
        waLastError = null;
        console.log("WA Connect: compte WhatsApp connecté.");
      }
      if (update.connection === "close") {
        waSocket = null;
        waQr = null;
        const statusCode = update.lastDisconnect?.error?.output?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;
        waState = loggedOut ? "logged_out" : "disconnected";
        if (!loggedOut && reconnectAllowed && !reconnectTimer) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            startWhatsApp().catch(err => console.error("Reconnexion WhatsApp impossible:", err.message));
          }, 5000);
        }
      }
    });
    sock.ev.on("messages.upsert", ({ messages, type }) => {
      if (type !== "notify") return;
      for (const msg of messages || []) {
        if (!msg?.message || msg.key?.remoteJid === "status@broadcast") continue;
        const text = messageText(msg.message);
        if (!text.trim()) continue;
        const jid = msg.key.remoteJid;
        const contact = String(msg.pushName || jid || "Contact").slice(0, 80);
        const seconds = Number(msg.messageTimestamp || Math.floor(Date.now() / 1000));
        const createdAt = new Date(seconds * 1000).toISOString().slice(0, 19).replace("T", " ");
        insertMessage.run(jid, contact, msg.key.fromMe ? "out" : "in", text.slice(0, 4000), createdAt, msg.key.id || null);
      }
    });
  } catch (err) {
    waSocket = null;
    waState = "error";
    waLastError = "Connexion impossible. Vérifie le déploiement et les journaux Render.";
    console.error("Erreur démarrage WhatsApp:", err);
  } finally {
    connecting = false;
  }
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

app.post("/api/logout", auth, (req, res) => {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  sessions.delete(token);
  res.json({ ok: true });
});

app.get("/api/health", (_req, res) => res.json({ ok: true, app: "WA Connect", whatsapp: waState }));
app.get("/api/status", auth, (_req, res) => res.json({
  mode: waState === "connected" ? "whatsapp" : "prototype",
  whatsapp: { connected: waState === "connected", state: waState, qr: waQr, error: waLastError }
}));

app.post("/api/whatsapp/connect", auth, async (_req, res) => {
  if (waState === "connected") return res.json({ ok: true, state: waState });
  if (!waSocket && !connecting) await startWhatsApp();
  res.json({ ok: true, state: waState });
});

app.post("/api/whatsapp/disconnect", auth, async (_req, res) => {
  reconnectAllowed = false;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = null;
  const socket = waSocket;
  waSocket = null;
  waQr = null;
  waState = "disconnected";
  try { if (socket) await socket.logout(); } catch (err) { console.warn("Déconnexion WhatsApp:", err.message); }
  try { fs.rmSync(AUTH_DIR, { recursive: true, force: true }); } catch {}
  res.json({ ok: true, state: waState });
});

app.get("/api/conversations", auth, (_req, res) => {
  const rows = db.prepare(`
    SELECT m.conversation_id, m.contact_name, m.body AS last_message, m.created_at,
      (SELECT COUNT(*) FROM messages x WHERE x.conversation_id=m.conversation_id AND x.direction='in') AS received_count
    FROM messages m
    WHERE m.id=(SELECT MAX(y.id) FROM messages y WHERE y.conversation_id=m.conversation_id)
    ORDER BY m.id DESC
  `).all();
  res.json(rows);
});

app.get("/api/messages/:id", auth, (req, res) => {
  res.json(db.prepare("SELECT * FROM messages WHERE conversation_id=? ORDER BY id ASC").all(req.params.id));
});

app.post("/api/messages/:id", auth, async (req, res) => {
  const body = String(req.body.body || "").trim();
  const conversationId = String(req.params.id).slice(0, 120);
  if (!body || body.length > 4000) return res.status(400).json({ error: "Message vide ou trop long." });
  if (!waSocket || waState !== "connected") {
    return res.status(409).json({ error: "WhatsApp n'est pas connecté. Connecte d'abord ton compte." });
  }
  try {
    const sent = await waSocket.sendMessage(conversationId, { text: body });
    const result = db.prepare(`
      INSERT INTO messages(conversation_id,contact_name,direction,body,wa_message_id)
      VALUES(?,?,?,?,?)
    `).run(conversationId, String(req.body.contactName || "Contact").slice(0, 80), "out", body, sent?.key?.id || null);
    res.status(201).json(db.prepare("SELECT * FROM messages WHERE id=?").get(result.lastInsertRowid));
  } catch (err) {
    console.error("Envoi WhatsApp échoué:", err.message);
    res.status(502).json({ error: "WhatsApp n'a pas confirmé l'envoi du message." });
  }
});

// Messages de démonstration locaux : ils ne proviennent pas de WhatsApp.
app.post("/api/demo", auth, (_req, res) => {
  const id = "demo-contact";
  db.prepare("INSERT INTO messages(conversation_id,contact_name,direction,body) VALUES(?,?,?,?)")
    .run(id, "Contact de démonstration", "in", "Ceci est un message de démonstration, pas un message WhatsApp.");
  res.json({ ok: true });
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, "0.0.0.0", () => {
  console.log(`WA Connect écoute sur ${PORT}`);
  if (fs.existsSync(path.join(AUTH_DIR, "creds.json"))) {
    startWhatsApp().catch(err => console.error("Reprise de session impossible:", err.message));
  }
});
