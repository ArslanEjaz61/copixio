"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

const money = (n) => `$${Number(n || 0).toFixed(Number.isInteger(Number(n)) ? 0 : 2)}`;
const day = (iso) => (iso ? new Date(iso).toUTCString().slice(5, 16) : "–");
const STATUS = { paid: ["Paid", "ok"], trial: ["Free trial", "info"], unpaid: ["Trial ended, not paid", "wait"] };

function CopyBtn({ text, label = "Copy", cls = "btn btn-line sm" }) {
  const [done, setDone] = useState(false);
  return <button className={cls} type="button" onClick={() => { navigator.clipboard?.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}>{done ? "Copied" : label}</button>;
}

async function send(method, body) {
  const r = await fetch("/api/affiliate", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  return { ok: !!r && r.ok, error: j.error || (!r ? "Could not reach Copixio. Try again." : null), field: j.field || null };
}

function HowItWorks({ terms }) {
  return (
    <ol className="aff-how">
      <li><b>Share your link</b><span>Post copixio.com/@yourname in your Telegram, WhatsApp or Discord community.</span></li>
      <li><b>Your community gets {terms.bonus} extra days</b><span>Everyone who signs up with your link trades free for {terms.total} days.</span></li>
      <li><b>You earn {money(terms.commission)} per payment</b><span>When someone you brought pays for a plan, {money(terms.commission)} goes to your affiliate wallet.</span></li>
    </ol>
  );
}

// not an affiliate yet: pick the handle
function Join({ terms }) {
  const router = useRouter();
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  async function submit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setErr(null);
    const r = await send("POST", { handle, community: f.get("community") || "", payoutAddress: f.get("payoutAddress") || "" });
    setBusy(false);
    if (r.ok) router.refresh(); else setErr(r);
  }
  return (
    <section className="panel">
      <div className="panel-h"><h2>Sign up as an affiliate</h2></div>
      <HowItWorks terms={terms} />
      <form className="form-col aff-join" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="aff-handle">Your link name</label>
          <div className="aff-handle"><span>copixio.com/@</span>
            <input className="input" id="aff-handle" value={handle} required maxLength={20} autoComplete="off" spellCheck="false" placeholder="yourname"
              onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} aria-invalid={err?.field === "handle"} />
          </div>
          <span className="hint">3 to 20 letters, numbers or _. It cannot be changed later.</span>
        </div>
        <div className="field">
          <label htmlFor="aff-com">Where will you share it? <span className="hint">(optional)</span></label>
          <input className="input" id="aff-com" name="community" maxLength={160} placeholder="e.g. t.me/yourchannel" />
        </div>
        <div className="field">
          <label htmlFor="aff-pay">USDT (TRC20) address for your earnings <span className="hint">(optional, you can add it later)</span></label>
          <input className="input mono" id="aff-pay" name="payoutAddress" maxLength={64} autoComplete="off" spellCheck="false" aria-invalid={err?.field === "payoutAddress"} />
        </div>
        <div className="note info">Your link needs its first sign-up within {terms.expire} days. A link nobody uses in that time expires.</div>
        {err && <div className="note bad" role="alert">{err.error}</div>}
        <div className="actions"><button className="btn btn-ink" type="submit" disabled={busy || handle.length < 3}>{busy ? "Creating…" : "Create my affiliate link"}</button></div>
      </form>
    </section>
  );
}

function Wallet({ aff, stats, support }) {
  const router = useRouter();
  const [addr, setAddr] = useState(aff.payoutAddress);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const subject = encodeURIComponent(`Affiliate withdrawal @${aff.handle}`);
  const body = encodeURIComponent(`Hello Copixio,\n\nPlease send my affiliate balance of ${money(stats.balance)} to my USDT (TRC20) address:\n${addr || "<address>"}\n\nAffiliate: ${aff.link}\n`);
  async function save(e) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const r = await send("PATCH", { payoutAddress: addr });
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
    if (r.ok) router.refresh();
  }
  return (
    <section className="panel">
      <div className="panel-h"><h2>Affiliate wallet</h2><span className="hint">Paid in USDT (TRC20)</span></div>
      <div className="kpis aff-wallet">
        <div><span className="lab">Balance</span><b className="num">{money(stats.balance)}</b></div>
        <div><span className="lab">Earned in total</span><b className="num">{money(stats.earned)}</b></div>
        <div><span className="lab">Withdrawn</span><b className="num">{money(stats.paidOut)}</b></div>
      </div>
      <form className="form-col" onSubmit={save}>
        <div className="field"><label htmlFor="aff-addr">Your USDT (TRC20) address</label>
          <div className="aff-row"><input className="input mono" id="aff-addr" value={addr} maxLength={64} onChange={(e) => setAddr(e.target.value.trim())} autoComplete="off" spellCheck="false" />
            <button className="btn btn-line" type="submit" disabled={busy || addr === aff.payoutAddress}>{busy ? "Saving…" : "Save"}</button></div></div>
        {msg && <div className={`note ${msg.ok ? "ok" : "bad"}`} role="status">{msg.text}</div>}
        <div className="note info">To withdraw, email us at <b>{support}</b> from this account&apos;s email. We send the balance to your address, usually within 2 working days.</div>
        <div className="actions"><a className={`btn btn-ink${stats.balance > 0 ? "" : " is-off"}`} aria-disabled={stats.balance <= 0} href={stats.balance > 0 ? `mailto:${support}?subject=${subject}&body=${body}` : undefined}>Email us to withdraw {money(stats.balance)}</a></div>
      </form>
      {stats.payouts.length > 0 && (
        <ul className="rows">{stats.payouts.map((p, i) => (
          <li key={i}><div className="row-main"><b className="num">{money(p.amount)} sent</b>{p.note && <span className="hint">{p.note}</span>}</div><span className="hint">{day(p.at)}</span></li>
        ))}</ul>
      )}
    </section>
  );
}

function Dashboard({ aff, stats, terms, support }) {
  const { link } = stats;
  return (
    <>
      <section className="panel">
        <div className="panel-h"><h2>Your affiliate link</h2>
          {link.live && link.ends && <span className="hint">Needs its first sign-up by {day(link.ends)}</span>}</div>
        <div className="aff-link-body">
          <div className="ipbox ref-link"><b className="mono">{aff.link}</b><CopyBtn text={aff.link} label="Copy link" cls="btn btn-ink sm" /></div>
          {!link.live && <div className="note bad">{link.why === "expired" ? `Nobody signed up with this link within ${terms.expire} days, so it expired.` : "This link is paused."} Email {support} to switch it on again.</div>}
          <p className="aff-sum"><b>{stats.signups}</b> {stats.signups === 1 ? "person" : "people"} signed up using your link{stats.signups ? <>, <b>{stats.pending}</b> still pending and <b>{stats.paid}</b> paid.</> : "."}</p>
        </div>
        <div className="kpis aff-kpis">
          <div><span className="lab">Signed up</span><b className="num">{stats.signups}</b></div>
          <div><span className="lab">Still pending</span><b className="num">{stats.pending}</b></div>
          <div><span className="lab">Paid</span><b className="num">{stats.paid}</b></div>
          <div><span className="lab">You earned</span><b className="num">{money(stats.earned)}</b></div>
        </div>
      </section>

      <Wallet aff={aff} stats={stats} support={support} />

      <section className="panel">
        <div className="panel-h"><h2>People who signed up with your link</h2><span className="hint">{money(terms.commission)} for each one who pays</span></div>
        {stats.rows.length === 0 ? <div className="empty"><b>No sign-ups yet</b><span>Share your link. People who sign up with it show here.</span></div> : (
          <div className="tbl"><table>
            <thead><tr><th>Email</th><th>Joined (UTC)</th><th>Status</th><th className="r">Your earnings</th></tr></thead>
            <tbody>{stats.rows.map((r) => (
              <tr key={r.id}>
                <td className="mono">{r.email}</td>
                <td className="hint">{day(r.joined)}</td>
                <td><span className={`pill ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span></td>
                <td className="r num">{r.status === "paid" ? <b>{money(r.amount)}</b> : <span className="hint">–</span>}</td>
              </tr>))}
            </tbody></table></div>
        )}
      </section>

      <section className="panel">
        <div className="panel-h"><h2>How it works</h2></div>
        <HowItWorks terms={terms} />
      </section>
    </>
  );
}

export default function AffiliatesClient({ aff, stats, terms, support }) {
  return aff ? <Dashboard aff={aff} stats={stats} terms={terms} support={support} /> : <Join terms={terms} />;
}
