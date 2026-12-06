import Link from "next/link";
import { Brand } from "@/components/Logo";
import { AFF_BONUS_DAYS, AFF_COMMISSION, AFF_EXPIRE_DAYS } from "@/lib/affiliate";
import "./affiliates.css";

export const metadata = { title: "Affiliates · Copixio", description: "Share Copixio with your trading community and earn for every member who pays." };
export const dynamic = "force-dynamic";

// 6 Dec (owner/Raid): the public affiliate page with the two ways in
export default function AffiliatesLanding() {
  const trial = Math.max(0, Number(process.env.TRIAL_DAYS ?? 7));
  return (
    <main className="afl">
      <header className="afl-top"><Brand href="/" /></header>
      <section className="afl-hero">
        <p className="afl-eyebrow">Copixio affiliates</p>
        <h1>Bring your community. Earn ${AFF_COMMISSION} for every member who pays.</h1>
        <p className="afl-lead">You get your own link, like <b className="mono">copixio.com/@yourname</b>. Members who join with it trade free for <b>{trial + AFF_BONUS_DAYS} days</b> instead of {trial}.</p>
        <div className="afl-cta">
          <Link className="btn btn-ink" href="/signup?next=/app/affiliates">Sign up as an affiliate</Link>
          <Link className="btn btn-line" href="/login?next=/app/affiliates">Log in as an affiliate</Link>
        </div>
      </section>
      <section className="afl-grid" aria-label="How it works">
        <div><b>1. Get your link</b><p>Sign up, pick your name and copy copixio.com/@yourname.</p></div>
        <div><b>2. Share it</b><p>Post it in your Telegram, WhatsApp or Discord group. Your members get {AFF_BONUS_DAYS} extra free days.</p></div>
        <div><b>3. Get paid</b><p>${AFF_COMMISSION} for every member who pays for a plan, in USDT. Email us to withdraw your balance.</p></div>
      </section>
      <p className="afl-fine">A link that gets no sign-up within {AFF_EXPIRE_DAYS} days expires. Earnings count when a member&apos;s payment is confirmed. See the <Link href="/terms">Terms of Use</Link>.</p>
    </main>
  );
}
