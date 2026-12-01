import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { Signal, Trade, User } from "@/lib/models";
import { currentUser } from "@/lib/auth";
import { lossSums } from "@/lib/risk";
import RiskClient from "@/components/app/RiskClient";

export const metadata = { title: "Risk & safety" };
export const dynamic = "force-dynamic";

// 1 Dec (Phase 3): account loss limits per day / week / month and the kill switch
export default async function RiskPage() {
  const user = await currentUser();
  if (!user) redirect("/login"); // a stale cookie: the page renders beside the layout, so it checks too
  await db();
  const [u, pnl, open, waiting] = await Promise.all([
    User.findById(user._id, { riskDayUsdt: 1, riskWeekUsdt: 1, riskMonthUsdt: 1, botPaused: 1, killedAt: 1 }).lean(),
    lossSums({ userId: user._id }),
    Trade.countDocuments({ userId: user._id, status: { $in: ["opening", "open", "closing"] } }),
    Signal.countDocuments({ userId: user._id, outcome: "waiting" }),
  ]);
  const initial = { limits: { day: u.riskDayUsdt || 0, week: u.riskWeekUsdt || 0, month: u.riskMonthUsdt || 0 }, pnl, open, waiting, paused: !!u.botPaused, killedAt: u.killedAt ? u.killedAt.toISOString() : null };
  return (
    <>
      <div className="ap-top"><div><h1>Risk &amp; safety</h1><p>Loss limits for your whole account, and the kill switch that closes everything at once.</p></div></div>
      <RiskClient initial={initial} />
    </>
  );
}
