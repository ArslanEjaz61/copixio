// pm2 "copixio-discord" (1 Dec): the Copixio Discord bot. It sits in users' OWN servers, where each user follows a signal
// community's announcement channel into a channel of theirs (Discord's Follow). It does two things:
//  - links a channel to a Copixio account: the user posts the one-time code from Signal groups ("cx-XXXXXX") there;
//  - reads every new message in linked channels that are switched on, exactly as the Telegram listener does (same
//    parser, same chart-picture reader, same trader queue). One Signal per user per message (unique index).
// A user's own Discord account is never used (self-bots break Discord's terms). Needs DISCORD_BOT_TOKEN, with the
// "Message Content Intent" switched on for the bot in the Discord developer portal.
try { process.loadEnvFile(new URL("../.env", import.meta.url)); } catch { /* env from pm2 */ }
import Redis from "ioredis";
import { Client, Events, GatewayIntentBits, PermissionFlagsBits } from "discord.js";
import { db } from "../lib/db.js";
import { Group, Signal, User } from "../lib/models.js";
import { redis } from "../lib/redis.js";
import { parseSignal } from "../lib/parser.js";
import { chatIdOf, LINK_RE, LINK_TTL_S } from "../lib/discord.js";

const log = (...a) => console.log(new Date().toISOString(), ...a);
const QUEUE = "cx:signals";
const CATCHUP_S = Number(process.env.CX_CATCHUP_S) || 300;
const MAX_IMG = 12 * 1024 * 1024;

if (!process.env.DISCORD_BOT_TOKEN) { log("DISCORD_BOT_TOKEN is not set: the Discord reader is idle"); setInterval(() => {}, 3600e3); }
else start().catch((e) => { log("fatal:", e.message); process.exit(1); });

// chatId ("dc:<channel>") -> [{ userId, groupId }] for the switched-on Discord groups
let subs = new Map();
async function loadSubs() {
  const gs = await Group.find({ source: "discord", enabled: true }, { userId: 1, chatId: 1, senderMode: 1, senders: 1 }).lean();
  const m = new Map();
  for (const g of gs) { if (!m.has(g.chatId)) m.set(g.chatId, []); m.get(g.chatId).push({ userId: String(g.userId), groupId: g._id, mode: g.senderMode || "all", senders: new Set(g.senders || []) }); }
  const fresh = [...m.keys()].filter((k) => !subs.has(k));
  subs = m;
  return fresh;
}

// the words of a message: its text plus what its embeds say (bots and followed channels often post embeds only)
function textOf(msg) {
  const parts = [msg.content || ""];
  for (const e of msg.embeds || []) {
    if (e.title) parts.push(e.title);
    if (e.description) parts.push(e.description);
    for (const f of e.fields || []) parts.push(`${f.name}: ${f.value}`);
  }
  return parts.filter(Boolean).join("\n").replace(/\*\*|__|`/g, "").slice(0, 4000);
}
function imageOf(msg) {
  const a = [...(msg.attachments?.values?.() || [])].find((x) => /^image\//.test(x.contentType || "") || /\.(png|jpe?g|webp)$/i.test(x.name || ""));
  if (a) return a.url;
  const e = (msg.embeds || []).find((x) => x.image?.url);
  return e ? e.image.url : null;
}

// chart pictures: one at a time (OCR is CPU work), 30 s download / 90 s reading caps, as in the Telegram listener
let chartLane = Promise.resolve();
let chartMod = null;
function readPicture(url, caption, at) {
  const job = chartLane.then(async () => {
    const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!r.ok) return { ok: false, reason: `picture could not be downloaded (${r.status})` };
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > MAX_IMG) return { ok: false, reason: "picture is empty or too big" };
    chartMod ||= await import("./chart/signal.mjs");
    let t;
    try {
      return await Promise.race([chartMod.chartSignal(buf, caption || "", at), new Promise((_, j) => { t = setTimeout(() => j(new Error("chart reading took over 90 s")), 90000); })]);
    } finally { clearTimeout(t); }
  });
  chartLane = job.catch(() => {});
  return job;
}

// 1 Dec (Phase 3): who posted it. A followed post (webhook) is the community's own announcement: { id: null }, which
// "admins only" lets through; a person is admin when they can manage the server (or own it).
function senderOf(msg) {
  if (msg.webhookId) return { id: null, name: msg.author?.username || "followed channel", admin: true };
  const m = msg.member;
  const admin = !!(msg.guild && (msg.guild.ownerId === msg.author?.id || m?.permissions?.has(PermissionFlagsBits.Administrator) || m?.permissions?.has(PermissionFlagsBits.ManageGuild)));
  return { id: msg.author?.id || null, name: m?.displayName || msg.author?.globalName || msg.author?.username || "someone", admin };
}
function senderBlocked(sub, who) {
  if (sub.mode === "all") return null;
  if (sub.mode === "selected") {
    if (who.id === null) return "a followed / webhook post is not one of the chosen people (Who can post signals: choose Admins only to trade them)";
    return sub.senders.has(who.id) ? null : `posted by ${who.name}, who is not one of the chosen people (Who can post signals)`;
  }
  return who.admin ? null : `posted by ${who.name}, who is not an admin of this server (Who can post signals)`;
}

const seen = new Set();
async function handleSignal(msg) {
  const chatId = chatIdOf(msg.channelId);
  const list = subs.get(chatId);
  if (!list?.length) return;
  if (seen.has(msg.id)) return;
  seen.add(msg.id);
  if (seen.size > 5000) seen.delete(seen.values().next().value);
  // users who already have this message (a catch-up after a restart) are not read again
  const have = new Set((await Signal.find({ chatId, messageId: msg.id }, { userId: 1 }).lean()).map((s) => String(s.userId)));
  const todo = list.filter((x) => !have.has(x.userId));
  if (!todo.length) return;

  const text = textOf(msg);
  const img = imageOf(msg);
  if (!text.trim() && !img) return;
  const who = senderOf(msg);
  const allowed = [];
  for (const sub of todo) {
    const blocked = senderBlocked(sub, who);
    if (!blocked) { allowed.push(sub); continue; }
    await Signal.create({ userId: sub.userId, groupId: sub.groupId, chatId, messageId: msg.id, text: (text || "(picture)").slice(0, 4000), parsed: { ok: false, reason: blocked }, outcome: "skipped", reason: blocked, senderId: who.id, senderName: who.name })
      .catch((e) => { if (e?.code !== 11000) log(`store ${sub.userId}: ${e.message}`); });
  }
  if (!allowed.length) return;
  let parsed = text.trim() ? parseSignal(text) : { ok: false, reason: "no text" };
  if (!parsed.ok && img && process.env.CHART_SIGNALS !== "off") {
    const c = await readPicture(img, text, msg.createdTimestamp || Date.now()).catch((e) => ({ ok: false, reason: `picture: ${e.message}` }));
    parsed = c.ok ? c : { ...parsed, ok: false, reason: text.trim() ? `${parsed.reason}; ${c.reason}` : c.reason };
  }
  for (const { userId, groupId } of allowed) {
    try {
      const s = await Signal.create({
        userId, groupId, chatId, messageId: msg.id, text: (text || (img ? "(picture)" : "")).slice(0, 4000), parsed, senderId: who.id, senderName: who.name,
        outcome: parsed.ok ? "queued" : "not_a_signal", reason: parsed.ok ? null : String(parsed.reason || "").slice(0, 500),
      });
      if (parsed.ok) { await redis().lpush(QUEUE, String(s._id)); log(`signal ${userId} ${chatId} ${parsed.base} ${parsed.side}`); }
    } catch (e) {
      if (e?.code !== 11000) log(`store ${userId}: ${e.message}`);
    }
  }
}

// "cx-XXXXXX" posted by a person (not a webhook / followed post, not a bot) links this channel to that Copixio account
async function handleLink(msg, code) {
  if (msg.webhookId || msg.author?.bot || !msg.guild) return false;
  code = code.toUpperCase().replace(/^CX-/, "cx-");
  const key = `dclink:${code}`;
  const userId = await redis().get(key).catch(() => null);
  if (!userId) { await msg.reply("That Copixio code is not valid any more. Make a new one in Copixio → Signal groups → Add from Discord.").catch(() => {}); return true; }
  await redis().del(key);
  const done = (gid, err = "") => redis().set(`dclinkdone:${code}`, `${userId}|${gid}|${err}`, "EX", LINK_TTL_S).catch(() => {});
  const user = await User.findById(userId, { _id: 1 }).lean();
  if (!user) { await done("", "account not found"); return true; }
  if ((await Group.countDocuments({ userId })) >= 200) {
    await done("", "You can follow at most 200 groups.");
    await msg.reply("Copixio: this account already follows 200 groups.").catch(() => {});
    return true;
  }
  const chatId = chatIdOf(msg.channelId);
  const title = `#${msg.channel?.name || "channel"} · ${msg.guild.name}`.slice(0, 200);
  const g = await Group.findOneAndUpdate(
    { userId, chatId },
    { $setOnInsert: { userId, chatId, enabled: false, kind: "channel", source: "discord" }, $set: { title, guildId: msg.guild.id } },
    { upsert: true, new: true }
  ).lean();
  await done(String(g._id));
  log(`linked ${userId} ${chatId} (${title})`);
  await msg.reply("✅ Linked to Copixio. Set this channel's money rules in Copixio → Signal groups and switch it on.").catch(() => {});
  return true;
}

async function catchUp(client, chatIds) {
  for (const chatId of chatIds) {
    const ch = await client.channels.fetch(chatId.slice(3)).catch(() => null);
    if (!ch?.messages) { log(`catch-up: channel ${chatId} not reachable (is the bot still in that server?)`); continue; }
    const msgs = await ch.messages.fetch({ limit: 10 }).catch(() => null);
    if (!msgs) continue;
    const since = Date.now() - CATCHUP_S * 1000;
    for (const m of [...msgs.values()].reverse()) if (m.createdTimestamp >= since && m.author?.id !== client.user.id) await handleSignal(m).catch((e) => log("catch-up:", e.message));
  }
}

async function start() {
  await db();
  await loadSubs();
  const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent] });
  client.on(Events.MessageCreate, async (msg) => {
    try {
      if (msg.author?.id === client.user.id) return;
      const code = (msg.content || "").match(LINK_RE);
      if (code && await handleLink(msg, code[1])) return;
      await handleSignal(msg);
    } catch (e) { log("message:", e.message); }
  });
  client.once(Events.ClientReady, async (c) => {
    log(`ready as ${c.user.tag} in ${c.guilds.cache.size} servers, ${subs.size} channels`);
    await catchUp(client, [...subs.keys()]);
  });
  client.on(Events.Error, (e) => log("client:", e.message));
  // switched on / off / added in the app -> reload; a new channel is caught up on its last few minutes
  const sub = new Redis(process.env.REDIS_URL || "redis://127.0.0.1:6379");
  sub.on("error", () => {});
  await sub.subscribe("cx:changed");
  const reload = async () => { const fresh = await loadSubs(); if (fresh.length && client.isReady()) await catchUp(client, fresh); };
  sub.on("message", () => reload().catch((e) => log("reload:", e.message)));
  setInterval(() => reload().catch((e) => log("reload:", e.message)), 60000);
  await client.login(process.env.DISCORD_BOT_TOKEN);
}
