import mongoose from "mongoose";
import { z } from "zod";
import { db } from "@/lib/db";
import { AffPayout, Affiliate, Payment, User } from "@/lib/models";
import { apiUser, bad, ok } from "@/lib/session-user";
import { notify } from "@/lib/notify";
import { creditAffiliate } from "@/lib/affiliate";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("payment"), id: z.string(), decision: z.enum(["approve", "reject"]), note: z.string().max(300).optional() }),
  z.object({ action: z.literal("plan"), userId: z.string(), plan: z.enum(["none", "starter", "pro", "desk"]), days: z.coerce.number().int().min(0).max(3660) }),
  z.object({ action: z.literal("pause"), userId: z.string(), paused: z.boolean() }),
  // 6 Dec (owner/Raid): affiliates -- record money sent to one, or pause / switch on (restarts the 30-day window)
  z.object({ action: z.literal("affPayout"), affiliateId: z.string(), amount: z.coerce.number().positive().max(100000), note: z.string().trim().max(300).optional() }),
  z.object({ action: z.literal("affStatus"), affiliateId: z.string(), status: z.enum(["active", "disabled"]) }),
]);

const addMonths = (from, m) => { const d = new Date(Math.max(Date.now(), from ? new Date(from).getTime() : 0)); d.setUTCMonth(d.getUTCMonth() + m); return d; };

export async function POST(req) {
  const [admin, deny] = await apiUser(req, { write: true, admin: true });
  if (deny) return deny;
  let b;
  try { b = Body.parse(await req.json()); } catch { return bad("Bad request."); }
  await db();

  if (b.action === "payment") {
    if (!mongoose.isValidObjectId(b.id)) return bad("Not found.", 404);
    const p = await Payment.findOneAndUpdate({ _id: b.id, status: "submitted" },
      { $set: { status: b.decision === "approve" ? "approved" : "rejected", note: b.note || null, decidedAt: new Date(), decidedBy: admin._id } }, { new: true });
    if (!p) return bad("This payment was already decided.", 409);
    const u = await User.findById(p.userId);
    if (b.decision === "approve") {
      const keep = u.plan === p.plan ? u.planUntil : null; // the same plan extends; another plan starts now
      // a paid plan starts from today when it replaces the free trial
      u.plan = p.plan; u.planUntil = addMonths(u.trial ? null : keep, p.months); u.trial = false; await u.save();
      await notify(u, `✅ Payment confirmed. Your ${p.plan} plan is active until ${u.planUntil.toDateString()}. The bot is on.`);
      // 6 Dec (owner/Raid): the affiliate who brought this user earns once, on their first paid plan
      const aff = await creditAffiliate(p, u).catch((e) => { console.log(`[affiliate] credit ${u._id}: ${e.message}`); return null; });
      if (aff && process.env.ADMIN_NOTIFY_CHAT && process.env.TG_BOT_TOKEN)
        await notify({ notifyChatId: process.env.ADMIN_NOTIFY_CHAT }, `🤝 Affiliate @${aff.handle} earned a commission (${u.email} paid)`).catch(() => {});
    } else {
      await notify(u, `⚠️ We could not confirm your ${p.method === "referral" ? `Binance referral sign-up (UID ${p.binanceUid})` : `payment (TXID ${p.txid})`}.${b.note ? ` ${b.note}` : ""} Reply to support if you think this is wrong.`);
    }
    return ok();
  }

  if (b.action === "plan") {
    if (!mongoose.isValidObjectId(b.userId)) return bad("Not found.", 404);
    const until = b.plan === "none" || b.days === 0 ? null : new Date(Date.now() + b.days * 864e5);
    await User.updateOne({ _id: b.userId }, { $set: { plan: b.plan, planUntil: until, trial: false } });
    return ok();
  }
  if (b.action === "pause") {
    if (!mongoose.isValidObjectId(b.userId)) return bad("Not found.", 404);
    await User.updateOne({ _id: b.userId }, { $set: { botPaused: b.paused } });
    return ok();
  }
  if (b.action === "affPayout" || b.action === "affStatus") {
    if (!mongoose.isValidObjectId(b.affiliateId)) return bad("Not found.", 404);
    const aff = await Affiliate.findById(b.affiliateId);
    if (!aff) return bad("Not found.", 404);
    if (b.action === "affStatus") {
      aff.status = b.status;
      if (b.status === "active") aff.activatedAt = new Date(); // a fresh 30 days for the first sign-up
      await aff.save();
      return ok();
    }
    const amount = Math.round(b.amount * 100) / 100;
    await AffPayout.create({ affiliateId: aff._id, amount, note: b.note || "", by: admin._id });
    const u = await User.findById(aff.userId);
    if (u) await notify(u, `💸 Copixio sent you $${amount} from your affiliate wallet.${b.note ? ` ${b.note}` : ""}`).catch(() => {});
    return ok();
  }
  return bad("Unknown action.");
}
