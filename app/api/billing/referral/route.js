import { z } from "zod";
import { db } from "@/lib/db";
import { Exchange, Payment } from "@/lib/models";
import { limit } from "@/lib/rate";
import { apiUser, bad, ok } from "@/lib/session-user";
import { notify } from "@/lib/notify";
import { unseal } from "@/lib/seal";
import { signed } from "@/lib/exchanges/binance";
import { BINANCE_REF_MONTHS as REF_MONTHS } from "@/lib/referral";

// 6 Dec (owner): a plan for opening a Binance account with Copixio's referral link (Copixio earns the referral).
// The user sends their Binance UID; an admin finds it in Binance's referral list and approves, like a USDT payment.
// When the user has connected a live Binance key, the UID is read from that key, so nobody can claim someone else's UID.

const Body = z.object({
  plan: z.enum(["starter", "pro", "desk"]),
  uid: z.string().trim().regex(/^\d{6,12}$/, "Your Binance UID is the 6 to 12 digit number on your Binance profile"),
});

async function keyUid(userId) {
  const conn = await Exchange.findOne({ userId, exchange: "binance", env: "live", status: "ok" }).lean();
  if (!conn) return null;
  try {
    const a = await signed("live", "GET", "/api/v3/account", { omitZeroBalances: "true" }, { key: unseal(conn.keySealed), secret: unseal(conn.secretSealed) });
    return a?.uid ? String(a.uid) : null;
  } catch { return null; }
}

export async function GET(req) {
  const [user, deny] = await apiUser(req);
  if (deny) return deny;
  if (!(await limit(`refuid:${user._id}`, 20, 3600))) return ok({ uid: null });
  await db();
  return ok({ uid: await keyUid(user._id) });
}

export async function POST(req) {
  const [user, deny] = await apiUser(req, { write: true });
  if (deny) return deny;
  if (!process.env.CX_BINANCE_REF_URL) return bad("The referral offer is not open yet.", 409);
  if (!(await limit(`payref:${user._id}`, 6, 3600, { failClosed: true }))) return bad("Too many submissions this hour.", 429);
  let b;
  try { b = Body.parse(await req.json()); } catch (e) { return bad(e?.issues?.[0]?.message || "Check the form."); }
  await db();
  if (await Payment.exists({ userId: user._id, status: "submitted" })) return bad("You already have a request waiting for confirmation.", 409);
  if (await Payment.exists({ userId: user._id, method: "referral", status: "approved" })) return bad("The referral offer can be used once per account.", 409);
  if (await Payment.exists({ method: "referral", binanceUid: b.uid, status: { $in: ["submitted", "approved"] } })) return bad("This Binance UID was already used for the offer.", 409);
  const own = await keyUid(user._id);
  if (own && own !== b.uid) return bad("This UID is not the Binance account you connected to Copixio. Use the UID of that account.", 409);
  const p = await Payment.create({ userId: user._id, plan: b.plan, months: REF_MONTHS, amountUsdt: 0, method: "referral", network: "BINANCE_REF", binanceUid: b.uid, uidVerified: !!own });
  if (process.env.ADMIN_NOTIFY_CHAT && process.env.TG_BOT_TOKEN)
    await notify({ notifyChatId: process.env.ADMIN_NOTIFY_CHAT }, `🤝 Binance referral claim: ${user.email} · ${b.plan} × ${REF_MONTHS}\nUID ${b.uid}${own ? " (matches their key)" : " (no key to check)"}`).catch(() => {});
  return ok({ id: String(p._id) });
}
