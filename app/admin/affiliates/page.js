import Link from "next/link";
import { Affiliate, User } from "@/lib/models";
import { requireAdmin, usd, when } from "@/lib/admin";
import { affLink, affStats } from "@/lib/affiliate";
import { AffiliateActions } from "@/components/admin/Actions";

export const metadata = { title: "Affiliates" };
export const dynamic = "force-dynamic";

// 6 Dec (owner/Raid): every affiliate, what they brought, earned and were paid. Pay them when they email support.
export default async function AdminAffiliates() {
  await requireAdmin();
  const affs = await Affiliate.find({}).sort({ createdAt: -1 }).limit(500).lean();
  const users = new Map((await User.find({ _id: { $in: affs.map((a) => a.userId) } }, { name: 1, email: 1 }).lean()).map((u) => [String(u._id), u]));
  const rows = await Promise.all(affs.map(async (a) => ({ a, s: await affStats(a) })));
  const owed = rows.reduce((t, r) => t + r.s.balance, 0);
  return (
    <>
      <div className="ap-top"><div><h1>Affiliates</h1><p>Affiliates earn a fixed amount once for each person they brought who pays. When one emails to withdraw, send the USDT to their address, then press Record payout.</p></div></div>
      <section className="panel">
        <div className="panel-h"><h2>All affiliates ({affs.length})</h2><span className="hint">{usd(owed)} USDT owed in total</span></div>
        {affs.length === 0 ? <div className="empty"><b>No affiliates yet</b><span>People who sign up on /affiliates show here.</span></div> : (
          <div className="tbl"><table>
            <thead><tr><th>Since (UTC)</th><th>Affiliate</th><th>Link</th><th className="r">Signed up</th><th className="r">Paid</th><th className="r">Earned</th><th className="r">Balance</th><th>Payout address</th><th></th></tr></thead>
            <tbody>{rows.map(({ a, s }) => {
              const u = users.get(String(a.userId));
              return (
                <tr key={String(a._id)}>
                  <td className="hint">{when(a.createdAt)}</td>
                  <td><Link href={`/admin/users/${a.userId}`}><b>{u?.name || "–"}</b></Link><span className="hint">{u?.email || "deleted user"}</span>{a.community && <span className="hint">{a.community}</span>}</td>
                  <td><span className="mono">{affLink(a.handle).replace(/^https?:\/\//, "")}</span> <span className={`pill ${s.link.live ? "ok" : "bad"}`}>{s.link.live ? "Active" : s.link.why === "expired" ? "Expired" : "Paused"}</span></td>
                  <td className="r num">{s.signups}</td>
                  <td className="r num">{s.paid}</td>
                  <td className="r num">{usd(s.earned)}</td>
                  <td className="r num"><b>{usd(s.balance)}</b></td>
                  <td className="mono hint" style={{ wordBreak: "break-all" }}>{a.payoutAddress || "–"}</td>
                  <td><AffiliateActions id={String(a._id)} status={a.status} balance={s.balance} /></td>
                </tr>);
            })}</tbody></table></div>
        )}
      </section>
    </>
  );
}
