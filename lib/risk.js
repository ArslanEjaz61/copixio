// 1 Dec (Phase 3): realised P&L of closed trades per UTC day / week (from Monday) / month, for the loss limits.
// Used by workers/trader.mjs (blocks new trades) and the Risk & safety page.
import { Trade } from "./models.js";

export const dayStart = () => new Date(new Date().setUTCHours(0, 0, 0, 0));
export const weekStart = () => { const d = dayStart(); return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 864e5); };
export const monthStart = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); };

// match: { userId } or { groupId }
export async function lossSums(match) {
  const day = dayStart(), week = weekStart(), month = monthStart();
  const from = week < month ? week : month;
  const [r] = await Trade.aggregate([
    { $match: { ...match, status: "closed", closedAt: { $gte: from } } },
    { $group: { _id: null,
      day: { $sum: { $cond: [{ $gte: ["$closedAt", day] }, "$pnlUsdt", 0] } },
      week: { $sum: { $cond: [{ $gte: ["$closedAt", week] }, "$pnlUsdt", 0] } },
      month: { $sum: { $cond: [{ $gte: ["$closedAt", month] }, "$pnlUsdt", 0] } } } },
  ]);
  return r ? { day: r.day, week: r.week, month: r.month } : { day: 0, week: 0, month: 0 };
}
