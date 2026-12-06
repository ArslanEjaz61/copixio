// 3 Dec (owner): "invite friends instead of paying".
// Every user has a link copixio.com/signup?ref=<code>. A friend who signs up with it, confirms the email and connects
// a WORKING LIVE exchange key (not demo, not a key already used on another Copixio account) earns the inviter
// REF_DAYS free days: added to the inviter's current plan, or Starter when the inviter has none.
// At most REF_MONTH_CAP rewarded friends per inviter per calendar month (UTC), so fake sign-ups cannot farm free time.
import crypto from "crypto";
import { Exchange, User, planOf } from "@/lib/models";

export const REF_DAYS = 10;
export const REF_MONTH_CAP = 10;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I

export const refLink = (code) => `${process.env.APP_URL || "https://copixio.com"}/signup?ref=${code}`;

export async function ensureRefCode(user) {
  if (user.refCode) return user.refCode;
  for (let i = 0; i < 6; i++) {
    const code = [...crypto.randomBytes(8)].map((b) => ALPHABET[b % ALPHABET.length]).join("");
    const r = await User.updateOne({ _id: user._id, refCode: { $exists: false } }, { $set: { refCode: code } }).catch(() => null); // duplicate code -> try again
    if (r?.modifiedCount) return code;
    const again = await User.findById(user._id, { refCode: 1 }).lean();
    if (again?.refCode) return again.refCode;
  }
  return null;
}

// the inviter behind a ?ref= code (never the person signing up)
export async function inviterFor(code, email) {
  if (!code || !/^[A-Z2-9]{8}$/.test(String(code).toUpperCase())) return null;
  const u = await User.findOne({ refCode: String(code).toUpperCase() }, { _id: 1, email: 1 }).lean();
  return u && u.email !== email ? u._id : null;
}

// called after a friend's exchange key was checked and saved
export async function creditReferral(user, exchange) {
  try {
    if (!user.referredBy || user.refRewardedAt || !user.emailVerifiedAt) return;
    if (exchange.env === "demo" || exchange.exchange === "mt5") return;
    if (await Exchange.exists({ exchange: exchange.exchange, keyTail: exchange.keyTail, userId: { $ne: user._id } })) return;
    // claim once (two keys added at the same time cannot both reward)
    const claim = await User.updateOne({ _id: user._id, refRewardedAt: null }, { $set: { refRewardedAt: new Date(), refRewardDays: 0 } });
    if (!claim.modifiedCount) return;
    const inviter = await User.findById(user.referredBy);
    if (!inviter) return;
    const d = new Date(), monthStart = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
    const thisMonth = await User.countDocuments({ referredBy: inviter._id, refRewardDays: { $gt: 0 }, refRewardedAt: { $gte: monthStart } });
    if (thisMonth >= REF_MONTH_CAP) return;
    const add = REF_DAYS * 864e5;
    if (planOf(inviter) !== "none") inviter.planUntil = new Date(new Date(inviter.planUntil).getTime() + add);
    else Object.assign(inviter, { plan: "starter", planUntil: new Date(Date.now() + add), trial: true });
    await inviter.save();
    await User.updateOne({ _id: user._id }, { $set: { refRewardDays: REF_DAYS } });
    console.log(`${new Date().toISOString()} [referral] ${user._id} earned ${inviter._id} ${REF_DAYS} days`);
  } catch (e) { console.log(`[referral] ${user._id}: ${e.message}`); }
}

export async function refStats(userId) {
  const [joined, rewarded] = await Promise.all([
    User.countDocuments({ referredBy: userId }),
    User.find({ referredBy: userId, refRewardDays: { $gt: 0 } }, { refRewardDays: 1 }).lean(),
  ]);
  return { joined, active: rewarded.length, days: rewarded.reduce((a, x) => a + (x.refRewardDays || 0), 0) };
}

// 6 Dec (owner): months of the chosen plan for opening a Binance account with Copixio's referral link (an admin approves)
export const BINANCE_REF_MONTHS = Math.max(1, Math.min(12, Number(process.env.CX_BINANCE_REF_MONTHS) || 1));
export const binanceRef = () => (process.env.CX_BINANCE_REF_URL ? { url: process.env.CX_BINANCE_REF_URL, code: process.env.CX_BINANCE_REF_CODE || "", months: BINANCE_REF_MONTHS } : null);
