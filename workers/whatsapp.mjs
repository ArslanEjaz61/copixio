// pm2 "copixio-whatsapp" (6 Dec, owner: Discord out, WhatsApp in). Each user links their OWN WhatsApp as a device by
// scanning a QR code (WhatsApp → Settings → Linked devices), like WhatsApp Web. This worker keeps one connection per
// linked user and reads new messages in the WhatsApp groups they switched on, exactly as the Telegram listener does
// (same parser, same chart-picture reader, same trader queue). One Signal per user per message (unique index).
// It never sends a message. Login keys: data/wa/<userId> (outside git, 0700).
//
// The web app talks to it through Redis:
//   publish cx:wa {op: "link" | "cancel" | "logout" | "groups", userId}
//   wa:qr:<uid>     the QR text while linking (60 s)
//   wa:st:<uid>     linking | connected | expired | logged_out | error:<why>
//   wa:groups:<uid> JSON [{ jid, title, size, announce }] (1 h)
try { process.loadEnvFile(new URL("../.env", import.meta.url)); } catch { /* env from pm2 */ }
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Redis from "ioredis";
import pino from "pino";
import makeWASocket, { Browsers, DisconnectReason, downloadMediaMessage, fetchLatestBaileysVersion, normalizeMessageContent, useMultiFileAuthState as fileAuthState } from "baileys";
import { db } from "../lib/db.js";
import { Group, Signal, WhatsApp } from "../lib/models.js";
import { redis } from "../lib/redis.js";
import { parseSignal } from "../lib/parser.js";

const log = (...a) => console.log(new Date().toISOString(), ...a);
const QUEUE = "cx:signals";
const CATCHUP_S = Number(process.env.CX_CATCHUP_S) || 300;
const MAX_IMG = 12 * 1024 * 1024;
const DATA = path.resolve(process.env.WA_DATA_DIR || fileURLToPath(new URL("../data/wa", import.meta.url)));
const quiet = pino({ level: "silent" });
const dirOf = (uid) => path.join(DATA, String(uid).replace(/[^a-f0-9]/gi, ""));
const chatIdOf = (jid) => `wa:${jid}`;

let version = null;
async function waVersion() {
  if (version) return version;
  try { version = (await fetchLatestBaileysVersion()).version; } catch { version = undefined; } // undefined = the library's own
  return version;
}

// userId -> { sock, linking, stop, tries, timer }
const conns = new Map();
// userId -> Map(chatId -> { groupId, mode, senders })
const subs = new Map();

async function loadSubs(userId) {
  const gs = await Group.find({ userId, source: "whatsapp", enabled: true }, { chatId: 1, senderMode: 1, senders: 1 }).lean();
  subs.set(String(userId), new Map(gs.map((g) => [g.chatId, { groupId: g._id, mode: g.senderMode || "all", senders: new Set(g.senders || []) }])));
}

const setSt = (uid, st, ttl = 600) => redis().set(`wa:st:${uid}`, st, "EX", ttl).catch(() => {});

async function saveGroups(uid, sock) {
  const all = await sock.groupFetchAllParticipating();
  const list = Object.values(all || {}).map((g) => ({ jid: g.id, title: String(g.subject || "WhatsApp group").slice(0, 200), size: (g.participants || []).length, announce: !!g.announce }))
    .sort((a, b) => a.title.localeCompare(b.title));
  await redis().set(`wa:groups:${uid}`, JSON.stringify(list), "EX", 3600);
  for (const g of Object.values(all || {})) meta.set(g.id, { at: Date.now(), m: g });
  return list.length;
}

// group metadata (admins) for "Who can post signals: Admins only", 10 minutes
const meta = new Map();
async function groupMeta(sock, jid) {
  const c = meta.get(jid);
  if (c && Date.now() - c.at < 10 * 60e3) return c.m;
  const m = await sock.groupMetadata(jid).catch(() => c?.m || null);
  if (m) meta.set(jid, { at: Date.now(), m });
  return m;
}

function textOf(msg) {
  const c = normalizeMessageContent(msg.message) || {};
  return String(c.conversation || c.extendedTextMessage?.text || c.imageMessage?.caption || c.videoMessage?.caption || c.documentMessage?.caption || "").slice(0, 4000);
}
const hasImage = (msg) => !!(normalizeMessageContent(msg.message) || {}).imageMessage;

// chart pictures: one at a time (OCR is CPU work), 30 s download / 90 s reading caps, as in the Telegram listener
let chartLane = Promise.resolve();
let chartMod = null;
let chartWaiting = 0; // review 6 Dec: a flood of pictures must not delay every user's signals past the catch-up window
function readPicture(sock, msg, caption, at) {
  const size = Number((normalizeMessageContent(msg.message) || {}).imageMessage?.fileLength || 0);
  if (size > MAX_IMG) return Promise.resolve({ ok: false, reason: "picture is too big" });
  if (chartWaiting >= 20) return Promise.resolve({ ok: false, reason: "too many pictures waiting to be read" });
  chartWaiting++;
  const job = chartLane.then(async () => {
    const buf = await Promise.race([
      downloadMediaMessage(msg, "buffer", {}, { logger: quiet, reuploadRequest: sock.updateMediaMessage }),
      new Promise((_, j) => setTimeout(() => j(new Error("download took over 30 s")), 30000)),
    ]);
    if (!buf?.length || buf.length > MAX_IMG) return { ok: false, reason: "picture is empty or too big" };
    chartMod ||= await import("./chart/signal.mjs");
    let t;
    try {
      return await Promise.race([chartMod.chartSignal(buf, caption || "", at), new Promise((_, j) => { t = setTimeout(() => j(new Error("chart reading took over 90 s")), 90000); })]);
    } finally { clearTimeout(t); }
  });
  chartLane = job.catch(() => {}).finally(() => { chartWaiting--; });
  return job.catch((e) => ({ ok: false, reason: `picture: ${e.message}` }));
}

async function senderOf(sock, msg) {
  const jid = msg.key.participant || msg.key.participantAlt || null;
  const id = jid ? jid.split("@")[0].split(":")[0] : null;
  const name = msg.pushName || id || "someone";
  const m = await groupMeta(sock, msg.key.remoteJid);
  const p = (m?.participants || []).find((x) => [x.id, x.lid, x.phoneNumber, x.jid].filter(Boolean).some((v) => v === jid || v === msg.key.participantAlt));
  return { id, name, admin: !!(p && (p.admin === "admin" || p.admin === "superadmin")) };
}
function senderBlocked(sub, who) {
  if (sub.mode === "all") return null;
  if (sub.mode === "selected") return sub.senders.has(who.id) ? null : `posted by ${who.name}, who is not one of the chosen people (Who can post signals)`;
  return who.admin ? null : `posted by ${who.name}, who is not an admin of this group (Who can post signals)`;
}

async function handleMessage(uid, sock, msg) {
  const jid = msg.key?.remoteJid;
  if (!jid?.endsWith("@g.us") || !msg.message) return;
  const chatId = chatIdOf(jid);
  const sub = subs.get(uid)?.get(chatId);
  if (!sub) return;
  const at = Number(msg.messageTimestamp || 0) * 1000 || Date.now();
  if (Date.now() - at > CATCHUP_S * 1000) return; // older than the catch-up window (a reconnect replays history)
  const messageId = msg.key.id;
  if (await Signal.exists({ userId: uid, chatId, messageId })) return;
  const text = textOf(msg);
  const img = hasImage(msg);
  if (!text.trim() && !img) return;
  const who = await senderOf(sock, msg);
  const base = { userId: uid, groupId: sub.groupId, chatId, messageId, senderId: who.id, senderName: who.name };
  const blocked = senderBlocked(sub, who);
  if (blocked) {
    await Signal.create({ ...base, text: (text || "(picture)").slice(0, 4000), parsed: { ok: false, reason: blocked }, outcome: "skipped", reason: blocked })
      .catch((e) => { if (e?.code !== 11000) log(`store ${uid}: ${e.message}`); });
    return;
  }
  let parsed = text.trim() ? parseSignal(text) : { ok: false, reason: "no text" };
  if (!parsed.ok && img && process.env.CHART_SIGNALS !== "off") {
    const c = await readPicture(sock, msg, text, at);
    parsed = c.ok ? c : { ...parsed, ok: false, reason: text.trim() ? `${parsed.reason}; ${c.reason}` : c.reason };
  }
  try {
    const s = await Signal.create({
      ...base, text: (text || (img ? "(picture)" : "")).slice(0, 4000), parsed,
      outcome: parsed.ok ? "queued" : "not_a_signal", reason: parsed.ok ? null : String(parsed.reason || "").slice(0, 500),
    });
    if (parsed.ok) { await redis().lpush(QUEUE, String(s._id)); log(`signal ${uid} ${chatId} ${parsed.base} ${parsed.side}`); }
  } catch (e) {
    if (e?.code !== 11000) log(`store ${uid}: ${e.message}`);
  }
}

async function wipe(uid) { await fs.rm(dirOf(uid), { recursive: true, force: true }).catch(() => {}); }

function stop(uid) {
  const c = conns.get(uid);
  if (!c) return;
  c.stop = true;
  clearTimeout(c.timer);
  try { c.sock?.end?.(undefined); } catch { /* already closed */ }
  conns.delete(uid);
}

// one change at a time per user (review 6 Dec: two quick commands made two sockets on one login)
const locks = new Map();
function locked(uid, fn) {
  const next = (locks.get(uid) || Promise.resolve()).then(fn, fn);
  const tail = next.catch(() => {});
  locks.set(uid, tail);
  tail.then(() => { if (locks.get(uid) === tail) locks.delete(uid); });
  return next;
}
const FATAL = new Set([DisconnectReason.connectionReplaced, DisconnectReason.forbidden, DisconnectReason.multideviceMismatch]);
const MAX_TRIES = 12;

// linking = a new QR login (keys wiped first); otherwise the saved login is resumed
function connect(uid, linking, tries = 0) { return locked(uid, () => connectNow(uid, linking, tries)); }
async function connectNow(uid, linking, tries) {
  stop(uid);
  if (linking) await wipe(uid);
  await fs.mkdir(dirOf(uid), { recursive: true, mode: 0o700 });
  const { state, saveCreds } = await fileAuthState(dirOf(uid));
  const c = { sock: null, linking, stop: false, tries, timer: null };
  conns.set(uid, c);
  const sock = makeWASocket({
    version: await waVersion(), auth: state, logger: quiet, browser: Browsers.ubuntu("Copixio"),
    markOnlineOnConnect: false, syncFullHistory: false, shouldSyncHistoryMessage: () => false, generateHighQualityLinkPreview: false,
  });
  c.sock = sock;
  sock.ev.on("creds.update", saveCreds);
  sock.ev.on("connection.update", async (u) => {
    if (c.stop) return;
    if (u.qr) { await redis().set(`wa:qr:${uid}`, u.qr, "EX", 60).catch(() => {}); await setSt(uid, "linking"); }
    if (u.connection === "open") {
      c.linking = false; c.tries = 0;
      const me = sock.user || {};
      const phone = String(me.id || "").split(/[:@]/)[0] || null;
      await WhatsApp.updateOne({ userId: uid }, { $set: { status: "connected", phone, name: me.name || me.notify || null, connectedAt: new Date(), lastError: null } }, { upsert: true });
      await redis().del(`wa:qr:${uid}`).catch(() => {});
      await setSt(uid, "connected", 3600);
      await loadSubs(uid);
      saveGroups(uid, sock).then((n) => log(`connected ${uid} ${phone} (${n} groups)`)).catch((e) => log(`groups ${uid}: ${e.message}`));
    }
    if (u.connection === "close") {
      const code = u.lastDisconnect?.error?.output?.statusCode;
      conns.delete(uid);
      if (code === DisconnectReason.loggedOut) {
        log(`logged out ${uid}`);
        await wipe(uid);
        await WhatsApp.updateOne({ userId: uid }, { $set: { status: "logged_out", lastError: "The device was removed in WhatsApp" } });
        await Group.updateMany({ userId: uid, source: "whatsapp", enabled: true }, { $set: { enabled: false } });
        await setSt(uid, "logged_out", 3600);
        return;
      }
      if (code === DisconnectReason.restartRequired) return void connect(uid, false, c.tries).catch((e) => log(`restart ${uid}: ${e.message}`)); // right after a scan
      if (c.linking) { // nobody scanned in time
        await wipe(uid);
        await WhatsApp.updateOne({ userId: uid, status: "linking" }, { $set: { status: "error", lastError: "The QR code expired" } });
        await setSt(uid, "expired");
        return;
      }
      if (FATAL.has(code) || c.tries >= MAX_TRIES) {
        const why = code === DisconnectReason.connectionReplaced ? "WhatsApp replaced this link with another session" : `WhatsApp keeps closing the link (${code || "?"})`;
        log(`stopped ${uid}: ${why}`);
        await WhatsApp.updateOne({ userId: uid }, { $set: { status: "error", lastError: why } });
        await setSt(uid, `error:${why}. Scan again in Connections.`, 3600);
        return;
      }
      const wait = Math.min(120e3, 5e3 * 2 ** Math.min(c.tries, 5));
      log(`closed ${uid} (${code || "?"}), again in ${wait / 1000} s`);
      const next = { ...c, sock: null };
      conns.set(uid, next);
      next.timer = setTimeout(() => { if (!next.stop) connect(uid, false, c.tries + 1).catch((e) => log(`reconnect ${uid}: ${e.message}`)); }, wait);
    }
  });
  sock.ev.on("messages.upsert", async ({ messages }) => {
    for (const m of messages || []) await handleMessage(uid, sock, m).catch((e) => log(`message ${uid}: ${e.message}`));
  });
  let groupsTimer = null;
  sock.ev.on("groups.update", () => { clearTimeout(groupsTimer); groupsTimer = setTimeout(() => { if (!c.stop) saveGroups(uid, sock).catch(() => {}); }, 30e3); });
}

async function command(raw) {
  let m;
  try { m = JSON.parse(raw); } catch { return; }
  const uid = String(m.userId || "");
  if (!/^[a-f0-9]{24}$/i.test(uid)) return;
  if (m.op === "link") return connect(uid, true);
  return locked(uid, () => commandNow(uid, m));
}
async function commandNow(uid, m) {
  if (m.op === "cancel") { const c = conns.get(uid); if (c?.linking) { stop(uid); await wipe(uid); await redis().del(`wa:qr:${uid}`).catch(() => {}); } return; }
  if (m.op === "logout") {
    const c = conns.get(uid);
    if (c?.sock) { c.stop = true; await c.sock.logout().catch(() => {}); }
    stop(uid); await wipe(uid);
    return;
  }
  if (m.op === "groups") { const c = conns.get(uid); if (c?.sock && !c.linking) await saveGroups(uid, c.sock); }
}

async function start() {
  await db();
  await fs.mkdir(DATA, { recursive: true, mode: 0o700 });
  const sub = new Redis(process.env.REDIS_URL || "redis://127.0.0.1:6379");
  sub.on("error", () => {});
  await sub.subscribe("cx:wa", "cx:changed");
  sub.on("message", (ch, raw) => {
    if (ch === "cx:wa") return void command(raw).catch((e) => log("command:", e.message));
    try { const m = JSON.parse(raw); if (m.kind === "groups" && conns.has(m.userId)) loadSubs(m.userId).catch(() => {}); } catch { /* not ours */ }
  });
  setInterval(async () => {
    const ids = [...conns.keys()];
    if (!ids.length) return;
    const rows = await WhatsApp.find({ userId: { $in: ids } }, { userId: 1, status: 1 }).lean().catch(() => null);
    if (!rows) return;
    const keep = new Map(rows.map((r) => [String(r.userId), r.status]));
    for (const uid of ids) {
      const st = keep.get(uid);
      if (st === "connected" || st === "linking") { loadSubs(uid).catch(() => {}); continue; }
      log(`closing ${uid}: no connected WhatsApp in the app (${st || "removed"})`);
      locked(uid, async () => { const c = conns.get(uid); if (c?.sock && !c.linking) { c.stop = true; await c.sock.logout().catch(() => {}); } stop(uid); await wipe(uid); }).catch(() => {});
    }
  }, 60e3);
  const linked = await WhatsApp.find({ status: "connected" }, { userId: 1 }).lean();
  log(`starting: ${linked.length} linked WhatsApp account(s)`);
  for (const w of linked) {
    await connect(String(w.userId), false).catch((e) => log(`start ${w.userId}: ${e.message}`));
    await new Promise((r) => setTimeout(r, 1500));
  }
}

start().catch((e) => { log("fatal:", e.message); process.exit(1); });
