import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { Affiliate } from "@/lib/models";
import { currentUser } from "@/lib/auth";
import { AFF_BONUS_DAYS, AFF_COMMISSION, AFF_EXPIRE_DAYS, affLink, affStats } from "@/lib/affiliate";
import AffiliatesClient from "@/components/app/AffiliatesClient";

export const metadata = { title: "Affiliates" };
export const dynamic = "force-dynamic";

const iso = (d) => (d ? new Date(d).toISOString() : null);

// 6 Dec (owner/Raid): become an affiliate, share copixio.com/@handle, see sign-ups, payments and the wallet
export default async function AffiliatesPage() {
  const user = await currentUser();
  if (!user) redirect("/login?next=/app/affiliates");
  await db();
  const aff = await Affiliate.findOne({ userId: user._id }).lean();
  const s = aff ? await affStats(aff) : null;
  const trialDays = Math.max(0, Number(process.env.TRIAL_DAYS ?? 7));
  const terms = { bonus: AFF_BONUS_DAYS, total: trialDays + AFF_BONUS_DAYS, commission: AFF_COMMISSION, expire: AFF_EXPIRE_DAYS };
  return (
    <>
      <div className="ap-top">
        <div><h1>Affiliates</h1><p>Share your Copixio link with your community. They get {terms.total} days free instead of {trialDays}, and you earn ${terms.commission} for every person who pays.</p></div>
        {aff && <span className={`pill ${s.link.live ? "ok" : "bad"}`}>{s.link.live ? "Link active" : s.link.why === "expired" ? "Link expired" : "Link paused"}</span>}
      </div>
      <AffiliatesClient
        terms={terms}
        support="support@copixio.com"
        aff={aff ? { handle: aff.handle, link: affLink(aff.handle), community: aff.community || "", payoutAddress: aff.payoutAddress || "" } : null}
        stats={s ? {
          ...s,
          rows: s.rows.map((r) => ({ ...r, joined: iso(r.joined), paidAt: iso(r.paidAt) })),
          payouts: s.payouts.map((p) => ({ ...p, at: iso(p.at) })),
          link: { live: s.link.live, why: s.link.why || null, ends: iso(s.link.ends) },
        } : null}
      />
    </>
  );
}
