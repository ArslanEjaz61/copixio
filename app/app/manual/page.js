import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { Exchange } from "@/lib/models";
import { currentUser } from "@/lib/auth";
import { exchangeView } from "@/lib/views";
import ManualTrade from "@/components/app/ManualTrade";

export const metadata = { title: "Manual trade" };
export const dynamic = "force-dynamic";

// 1 Dec: type or paste a signal and the bot places it on your exchange (like Cornix's manual entry)
export default async function ManualPage() {
  const user = await currentUser();
  if (!user) redirect("/login"); // a stale cookie: the page renders beside the layout, so it checks too
  await db();
  const exchanges = await Exchange.find({ userId: user._id, status: "ok" }).sort({ createdAt: 1 }).lean();
  return (
    <>
      <div className="ap-top"><div><h1>Manual trade</h1><p>Type or paste a signal. The bot reads it the same way it reads your groups and places it on your exchange.</p></div></div>
      <ManualTrade exchanges={JSON.parse(JSON.stringify(exchanges.map(exchangeView)))} />
    </>
  );
}
