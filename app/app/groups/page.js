import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { Exchange, Group, Telegram, WhatsApp } from "@/lib/models";
import { currentUser } from "@/lib/auth";
import { exchangeView, groupView } from "@/lib/views";
import SignalGroups from "@/components/app/SignalGroups";

export const metadata = { title: "Signal groups" };
export const dynamic = "force-dynamic";

export default async function GroupsPage({ searchParams }) {
  const user = await currentUser();
  if (!user) redirect("/login"); // a stale cookie: the page renders beside the layout, so it checks too
  await db();
  const sp = (await searchParams) || {};
  const [t, exchanges, wa] = await Promise.all([
    Telegram.findOne({ userId: user._id, status: "connected" }, { tgUserId: 1 }).lean(),
    Exchange.find({ userId: user._id, status: "ok" }).sort({ createdAt: 1 }).lean(),
    WhatsApp.findOne({ userId: user._id, status: "connected" }, { _id: 1 }).lean(),
  ]);
  // 24 Nov: only the groups added with the Telegram account that is connected now
  // 6 Dec: plus the WhatsApp groups, which do not depend on the Telegram account (Discord removed)
  const groups = await Group.find({ userId: user._id, $or: [{ source: "whatsapp" }, ...(t ? [{ tgUserId: String(t.tgUserId), source: { $nin: ["discord", "whatsapp"] } }] : [])] }).sort({ createdAt: 1 }).lean();
  const plain = (x) => JSON.parse(JSON.stringify(x));
  return (
    <>
      <div className="ap-top"><div><h1>Signal groups</h1><p>The Telegram and WhatsApp groups the bot reads, and the money rules for each one.</p></div></div>
      <SignalGroups connected={!!t} whatsapp={!!wa} openPicker={sp.add === "1" || sp.add === "wa"} startTab={sp.add === "wa" ? "whatsapp" : "telegram"} initialGroups={plain(groups.map(groupView))} exchanges={plain(exchanges.map(exchangeView))} />
    </>
  );
}
