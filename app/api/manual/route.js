// 1 Dec: Manual trade (like Cornix's manual entry). The user types or pastes a signal; it is read by the same parser as
// the Telegram groups and goes through the same trader, under the user's hidden "Manual entry" group (chatId "manual",
// enabled:false so the listener and the plan's group cap never see it; Group.manual lets the trader trade it).
import crypto from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import { db } from "@/lib/db";
import { Exchange, Group, Signal } from "@/lib/models";
import { apiUser, bad, ok } from "@/lib/session-user";
import { redis } from "@/lib/redis";
import { limit } from "@/lib/rate";
import { parseManual } from "@/lib/parser";
import { FUTURES_IDS, exchangeName } from "@/lib/exchanges/list";

const QUEUE = "cx:signals";
const MANUAL = "manual";

const view = (s) => ({
  id: String(s._id), text: s.text, parsed: s.parsed?.ok ? s.parsed : null, outcome: s.outcome, reason: s.reason || null,
  tradeId: s.tradeId ? String(s.tradeId) : null, at: s.createdAt,
});
const settingsOf = (g) => (g ? { exchangeId: g.exchangeId ? String(g.exchangeId) : "", market: g.market === "futures" ? "futures" : "spot", sizeUsdt: g.sizeUsdt, leverage: g.leverage || 5 } : null);

// GET            -> the last settings and the last 15 manual entries
// GET ?id=<sig>  -> one entry (the page polls it until the trader has answered)
export async function GET(req) {
  const [user, deny] = await apiUser(req);
  if (deny) return deny;
  await db();
  const id = new URL(req.url).searchParams.get("id");
  const g = await Group.findOne({ userId: user._id, chatId: MANUAL }).lean();
  if (id) {
    if (!mongoose.isValidObjectId(id) || !g) return bad("Not found.", 404);
    const s = await Signal.findOne({ _id: id, userId: user._id, groupId: g._id }).lean();
    return s ? ok({ entry: view(s) }) : bad("Not found.", 404);
  }
  const recent = g ? await Signal.find({ userId: user._id, groupId: g._id }).sort({ createdAt: -1 }).limit(15).lean() : [];
  return ok({ settings: settingsOf(g), recent: recent.map(view) });
}

const Body = z.object({
  text: z.string().trim().min(3).max(2000),
  exchangeId: z.string().min(1),
  market: z.enum(["spot", "futures"]),
  sizeUsdt: z.coerce.number().min(1).max(1e6),
  leverage: z.coerce.number().int().min(1).max(20).optional().default(5),
});

export async function POST(req) {
  const [user, deny] = await apiUser(req, { write: true });
  if (deny) return deny;
  if (!(await limit(`manual:${user._id}`, 10, 60))) return bad("Too many manual trades in a minute. Wait a moment.", 429);
  let b;
  try { b = Body.parse(await req.json()); } catch (e) { return bad(e?.issues?.[0] ? `${e.issues[0].path.join(".")}: ${e.issues[0].message}` : "Check the form and try again."); }

  const p = parseManual(b.text);
  if (!p.ok) return bad(`Could not read a trade from that text: ${p.reason}.`);

  await db();
  const x = mongoose.isValidObjectId(b.exchangeId) ? await Exchange.findOne({ _id: b.exchangeId, userId: user._id }, { exchange: 1, status: 1 }).lean() : null;
  if (!x) return bad("Choose one of your connected exchanges.");
  if (x.status !== "ok") return bad(`The ${exchangeName(x.exchange)} key is not working. Check it in Connections.`);
  const market = x.exchange === "mt5" ? "spot" : b.market; // MetaTrader 5 decides by the symbol
  if (x.exchange !== "mt5") {
    if (p.fx) return bad("That is a forex / gold signal. Choose a MetaTrader 5 account for it.");
    if (market === "futures" && !FUTURES_IDS.includes(x.exchange)) return bad(`Futures are not available on ${exchangeName(x.exchange)} in Copixio yet. Use Spot.`);
    if (market === "spot" && p.side === "short") return bad("A short can only be opened on futures. Choose Futures.");
  }

  const g = await Group.findOneAndUpdate(
    { userId: user._id, chatId: MANUAL },
    {
      $setOnInsert: { userId: user._id, chatId: MANUAL, title: "Manual entry", kind: "user", manual: true, enabled: false, tgUserId: MANUAL, maxOpen: 50 },
      // the user chose the market: a coin that is not there is skipped, never moved to futures
      $set: { exchangeId: x._id, market, sizeMode: "fixed", sizeUsdt: b.sizeUsdt, leverage: b.leverage, notOnSpot: "skip", slMode: "signal", tpMode: "signal" },
    },
    { upsert: true, new: true }
  ).lean();

  const s = await Signal.create({ userId: user._id, groupId: g._id, chatId: MANUAL, messageId: `m${Date.now()}${crypto.randomBytes(3).toString("hex")}`, text: b.text,
    parsed: { ...p, rules: { exchangeId: String(x._id), market, sizeUsdt: b.sizeUsdt, leverage: b.leverage } }, outcome: "queued" });
  try { await redis().lpush(QUEUE, String(s._id)); }
  catch {
    await Signal.updateOne({ _id: s._id }, { $set: { outcome: "error", reason: "the trade queue is not answering; nothing was placed" } });
    return bad("Copixio could not queue the trade. Nothing was placed. Try again.", 503);
  }
  return ok({ entry: view(s.toObject()) });
}
