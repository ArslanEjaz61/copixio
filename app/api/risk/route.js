// 1 Dec (Phase 3): Risk & safety. GET -> account loss limits, this day / week / month's realised P&L, open trades and
// waiting signals, whether the bot is paused. PUT -> save the limits. POST { action: "kill" } -> the KILL SWITCH: the bot
// is paused, every open trade gets a market close (the trader worker sells within seconds; MetaTrader 5 trades close
// through the EA), waiting / queued signals are dropped. POST { action: "resume" } -> the bot trades again.
import { z } from "zod";
import { db } from "@/lib/db";
import { Signal, Trade, User } from "@/lib/models";
import { apiUser, bad, ok } from "@/lib/session-user";
import { limit } from "@/lib/rate";
import { lossSums } from "@/lib/risk";

const LIVE = ["opening", "open", "closing"];

async function summary(user) {
  const u = await User.findById(user._id, { riskDayUsdt: 1, riskWeekUsdt: 1, riskMonthUsdt: 1, botPaused: 1, killedAt: 1 }).lean();
  const [pnl, open, waiting] = await Promise.all([
    lossSums({ userId: user._id }),
    Trade.countDocuments({ userId: user._id, status: { $in: LIVE } }),
    Signal.countDocuments({ userId: user._id, outcome: "waiting" }),
  ]);
  return { limits: { day: u.riskDayUsdt || 0, week: u.riskWeekUsdt || 0, month: u.riskMonthUsdt || 0 }, pnl, open, waiting, paused: !!u.botPaused, killedAt: u.killedAt || null };
}

export async function GET(req) {
  const [user, deny] = await apiUser(req);
  if (deny) return deny;
  await db();
  return ok(await summary(user));
}

const Limits = z.object({ day: z.coerce.number().min(0).max(1e7), week: z.coerce.number().min(0).max(1e7), month: z.coerce.number().min(0).max(1e7) });
export async function PUT(req) {
  const [user, deny] = await apiUser(req, { write: true });
  if (deny) return deny;
  let b;
  try { b = Limits.parse(await req.json()); } catch { return bad("Use numbers of 0 or more (0 = no limit)."); }
  await db();
  await User.updateOne({ _id: user._id }, { $set: { riskDayUsdt: b.day, riskWeekUsdt: b.week, riskMonthUsdt: b.month } });
  return ok(await summary(user));
}

const Action = z.object({ action: z.enum(["kill", "resume"]), confirm: z.string().optional() });
export async function POST(req) {
  const [user, deny] = await apiUser(req, { write: true });
  if (deny) return deny;
  let b;
  try { b = Action.parse(await req.json()); } catch { return bad("Unknown action."); }
  await db();
  if (b.action === "resume") {
    await User.updateOne({ _id: user._id }, { $set: { botPaused: false } });
    return ok({ ...(await summary(user)), message: "The bot is on again. New signals will be traded." });
  }
  if (b.confirm !== "CLOSE ALL") return bad("Type CLOSE ALL to confirm.");
  if (!(await limit(`kill:${user._id}`, 10, 600))) return bad("Too many tries. Wait a few minutes.", 429);
  // pause first, so nothing new opens while the closes go out
  await User.updateOne({ _id: user._id }, { $set: { botPaused: true, killedAt: new Date() } });
  const closing = await Trade.updateMany({ userId: user._id, status: { $in: ["opening", "open"] } }, { $set: { closeRequested: true } });
  const dropped = await Signal.updateMany({ userId: user._id, outcome: { $in: ["waiting", "queued"] } }, { $set: { outcome: "skipped", reason: "kill switch: the bot was stopped and every trade closed" } });
  return ok({ ...(await summary(user)), closing: closing.modifiedCount, dropped: dropped.modifiedCount,
    message: `Kill switch on: the bot is paused and ${closing.modifiedCount} trade${closing.modifiedCount === 1 ? " is" : "s are"} being closed at market.` });
}
