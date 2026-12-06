// 6 Dec (owner/Raid): affiliates.
// - An affiliate is a Copixio account with a handle; its link is copixio.com/@handle (rewritten to /a/handle).
// - Someone who signs up through the link gets AFF_BONUS_DAYS extra free trial days (7 + 3 = 10 by default).
// - When an admin approves that person's first PAID payment (USDT or card, not the free Binance-referral plan), the
//   affiliate earns AFF_COMMISSION once (one AffCommission per referred user).
// - Withdrawals: the affiliate emails support; an admin pays and records an AffPayout. Balance = earned - paid out.
// - Protection: a link that brings nobody within AFF_EXPIRE_DAYS of being made expires (an admin can reactivate it).
import { AffCommission, AffPayout, Affiliate, User, planOf } from "@/lib/models";

export const AFF_BONUS_DAYS = Math.max(0, Number(process.env.CX_AFF_BONUS_DAYS ?? 3));
export const AFF_COMMISSION = Math.max(0, Number(process.env.CX_AFF_COMMISSION ?? 5));
export const AFF_EXPIRE_DAYS = 30;
export const HANDLE_RE = /^[a-z0-9_]{3,20}$/;
const RESERVED = new Set(["admin", "administrator", "copixio", "support", "help", "app", "api", "login", "signup", "billing", "affiliate", "affiliates", "root", "system", "official", "team", "staff"]);

export const affLink = (handle) => `${process.env.APP_URL || "https://copixio.com"}/@${handle}`;
export const handleProblem = (h) => (!HANDLE_RE.test(h) ? "Use 3 to 20 letters, numbers or _ (no spaces)." : RESERVED.has(h) ? "That name is reserved. Pick another." : null);

// expired = disabled, or no sign-up at all within AFF_EXPIRE_DAYS of activation
export function linkState(aff, signups) {
  if (aff.status !== "active") return { live: false, why: "disabled" };
  if (signups > 0) return { live: true };
  const ends = new Date(new Date(aff.activatedAt).getTime() + AFF_EXPIRE_DAYS * 864e5);
  return ends > new Date() ? { live: true, ends } : { live: false, why: "expired", ends };
}

// the affiliate behind a link, only while its link is live
export async function liveAffiliate(handle) {
  const h = String(handle || "").trim().toLowerCase();
  if (!HANDLE_RE.test(h)) return null;
  const aff = await Affiliate.findOne({ handle: h }).lean();
  if (!aff) return null;
  const n = (await User.exists({ affiliateId: aff._id })) ? 1 : 0;
  return linkState(aff, n).live ? aff : null;
}

// the extra trial days a new user gets for coming through an affiliate link
export const trialBonus = (user) => (user?.affiliateId ? AFF_BONUS_DAYS : 0);

// called when an admin approves a payment: pays the affiliate once for this user's first paid plan
export async function creditAffiliate(payment, user) {
  if (!user?.affiliateId || payment.method === "referral" || !(Number(payment.amountUsdt) > 0) || !(AFF_COMMISSION > 0)) return null;
  const aff = await Affiliate.findById(user.affiliateId).lean();
  if (!aff || String(aff.userId) === String(user._id)) return null;
  const r = await AffCommission.updateOne({ userId: user._id },
    { $setOnInsert: { affiliateId: aff._id, userId: user._id, paymentId: payment._id, amount: AFF_COMMISSION } }, { upsert: true });
  return r.upsertedCount ? aff : null;
}

const mask = (email) => { const [a, d] = String(email || "").split("@"); return a && d ? `${a.slice(0, 2)}${"•".repeat(Math.max(2, Math.min(6, a.length - 2)))}@${d}` : "–"; };

// everything the affiliate dashboard shows
export async function affStats(aff) {
  const [users, comms, pays] = await Promise.all([
    User.find({ affiliateId: aff._id }, { email: 1, createdAt: 1, emailVerifiedAt: 1, plan: 1, planUntil: 1, trial: 1 }).sort({ createdAt: -1 }).limit(1000).lean(),
    AffCommission.find({ affiliateId: aff._id }).lean(),
    AffPayout.find({ affiliateId: aff._id }).sort({ createdAt: -1 }).lean(),
  ]);
  const paidBy = new Map(comms.map((c) => [String(c.userId), c]));
  const rows = users.map((u) => {
    const c = paidBy.get(String(u._id));
    const status = c ? "paid" : planOf(u) !== "none" && u.trial ? "trial" : "unpaid";
    return { id: String(u._id), email: mask(u.email), joined: u.createdAt, status, amount: c?.amount || 0, paidAt: c?.createdAt || null };
  });
  const earned = comms.reduce((a, c) => a + c.amount, 0);
  const paidOut = pays.reduce((a, p) => a + p.amount, 0);
  const r2 = (n) => Math.round(n * 100) / 100;
  return {
    signups: rows.length,
    paid: rows.filter((r) => r.status === "paid").length,
    pending: rows.filter((r) => r.status !== "paid").length,
    inTrial: rows.filter((r) => r.status === "trial").length,
    earned: r2(earned), paidOut: r2(paidOut), balance: r2(earned - paidOut),
    rows, payouts: pays.map((p) => ({ amount: p.amount, at: p.createdAt, note: p.note || "" })),
    link: linkState(aff, rows.length),
  };
}
