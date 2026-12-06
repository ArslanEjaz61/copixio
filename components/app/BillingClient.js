"use client";
import { useEffect, useRef, useState } from "react";

const usd = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const lim = (n, one, many) => (n >= 1000 ? `Unlimited ${many}` : `${n} ${n === 1 ? one : many}`);

function CopyBtn({ text, label = "Copy", cls = "btn btn-line sm" }) {
  const [done, setDone] = useState(false);
  return (
    <button className={cls} type="button" onClick={() => { navigator.clipboard?.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}>
      {done ? "Copied" : label}
    </button>
  );
}

// 3 Dec (owner): invite friends instead of paying
function Referral({ referral }) {
  if (!referral) return null;
  const { link, joined, active, days, perFriend, cap } = referral;
  return (
    <section className="panel ref-card">
      <div className="panel-h"><h2>Invite friends, use Copixio free</h2></div>
      <div className="ref-body">
        <p>Share your link. For every friend who signs up with it, confirms their email and connects a live exchange account, you get <b>{perFriend} free days</b>, added to your plan (or a Starter plan if you have none).</p>
        <div className="ipbox ref-link"><b className="mono">{link}</b><CopyBtn text={link} label="Copy link" cls="btn btn-ink sm" /></div>
        <div className="kpis ref-kpis">
          <div><span className="lab">Friends joined</span><b className="num">{joined}</b></div>
          <div><span className="lab">Counted</span><b className="num">{active}</b></div>
          <div><span className="lab">Free days earned</span><b className="num">{days}</b></div>
        </div>
        <p className="hint">A friend counts once, with a working live key (demo keys and keys already used on another Copixio account do not count). Up to {cap} friends a month. Your friends also get the free trial.</p>
      </div>
    </section>
  );
}

const Months = ({ months, setMonths, id }) => (
  <div className="field"><label htmlFor={id}>Months</label>
    <select className="input" id={id} value={months} onChange={(e) => setMonths(Number(e.target.value))}>
      {[1, 3, 6, 12].map((m) => <option key={m} value={m}>{m} month{m > 1 ? "s" : ""}</option>)}
    </select></div>
);

// Card: Stripe's own checkout page takes the card, so no card number ever reaches Copixio. Not switched on yet.
function CardPay({ total, months, setMonths, stripe }) {
  return (
    <div className="pay-body">
      <Months months={months} setMonths={setMonths} id="m-card" />
      <div className="pay-card-face" aria-hidden="true">
        <span className="pay-brands"><i>VISA</i><i>Mastercard</i><i>Apple Pay</i><i>Google Pay</i></span>
        <span className="pay-card-total">Total <b className="num">${total}</b></span>
      </div>
      {!stripe && <div className="note info">Card payments open soon. You can pay with USDT or use the Binance referral now.</div>}
      <p className="hint">You enter your card on Stripe&apos;s secure page. Copixio never sees your card number.</p>
      <div className="actions"><button className="btn btn-ink" type="button" disabled={!stripe}>Pay ${total} with card</button></div>
    </div>
  );
}

function UsdtPay({ plan, total, months, setMonths, address, pending }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  if (!address) return <div className="pay-body"><div className="note info">USDT payments open soon. You can set everything up now.</div></div>;
  async function submit(e) {
    e.preventDefault();
    const txid = new FormData(e.currentTarget).get("txid");
    setBusy(true); setMsg(null);
    const r = await fetch("/api/billing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan, months, txid }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    setMsg(r && r.ok ? { ok: true, text: "Thanks. We are confirming the payment; your plan switches on as soon as it is confirmed." } : { ok: false, text: j.error || "Could not send. Try again." });
  }
  return (
    <form className="pay-body" onSubmit={submit}>
      <Months months={months} setMonths={setMonths} id="m-usdt" />
      <div className="note info">Send exactly <b className="num">{total} USDT</b> on the <b>TRON (TRC20)</b> network to this address, then paste the transaction hash.</div>
      <div className="ipbox" style={{ flexWrap: "wrap" }}><b className="num" style={{ wordBreak: "break-all" }}>{address}</b><CopyBtn text={address} /></div>
      <p className="hint">Only send USDT on the TRON network. Coins sent on another network cannot be recovered.</p>
      <div className="field"><label htmlFor="txid">Transaction hash (TXID)</label><input className="input mono" id="txid" name="txid" required autoComplete="off" spellCheck="false" /></div>
      {msg && <div className={`note ${msg.ok ? "ok" : "bad"}`} role="status">{msg.text}</div>}
      <div className="actions"><button className="btn btn-ink" type="submit" disabled={busy || pending || msg?.ok}>{busy ? "Sending…" : "I have paid"}</button></div>
    </form>
  );
}

// 6 Dec (owner): a plan for opening a Binance account with Copixio's referral link
function BinanceRef({ plan, planName, binRef, pending }) {
  const [uid, setUid] = useState("");
  const [fromKey, setFromKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    if (!binRef) return;
    let live = true;
    fetch("/api/billing/referral").then((r) => r.json()).then((j) => { if (live && j?.uid) { setUid(j.uid); setFromKey(true); } }).catch(() => {});
    return () => { live = false; };
  }, [binRef]);
  if (!binRef) return <div className="pay-body"><div className="note info">The Binance referral offer opens soon.</div></div>;
  const m = binRef.months;
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const r = await fetch("/api/billing/referral", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan, uid }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    setMsg(r && r.ok ? { ok: true, text: `Thanks. We are checking your Binance sign-up; your ${planName} plan switches on as soon as it is confirmed.` } : { ok: false, text: j.error || "Could not send. Try again." });
  }
  return (
    <form className="pay-body" onSubmit={submit}>
      <p>Open a <b>new</b> Binance account with our link and get <b>{m} month{m > 1 ? "s" : ""} of {planName}</b> free.</p>
      <ol className="pay-steps">
        <li>
          <span>Sign up on Binance with our link{binRef.code ? <> or referral code <b className="mono">{binRef.code}</b></> : null}.</span>
          <span className="pay-step-act">
            <a className="btn btn-ink sm" href={binRef.url} target="_blank" rel="noopener noreferrer">Open Binance</a>
            {binRef.code && <CopyBtn text={binRef.code} label="Copy code" />}
          </span>
        </li>
        <li><span>Finish the sign-up and identity check on Binance.</span></li>
        <li><span>Enter your Binance UID (Binance app: tap your profile picture, the UID is under your name).</span></li>
      </ol>
      <div className="field"><label htmlFor="bn-uid">Binance UID</label>
        <input className="input mono" id="bn-uid" inputMode="numeric" pattern="\d{6,12}" required value={uid} onChange={(e) => { setUid(e.target.value.replace(/\D/g, "")); setFromKey(false); }} autoComplete="off" />
        {fromKey && <span className="hint">Read from the Binance account you connected.</span>}
      </div>
      <p className="hint">Only accounts opened with our link count, one per person. We check the UID in our Binance referral list, usually within a few hours.</p>
      {msg && <div className={`note ${msg.ok ? "ok" : "bad"}`} role="status">{msg.text}</div>}
      <div className="actions"><button className="btn btn-ink" type="submit" disabled={busy || pending || msg?.ok || !uid}>{busy ? "Sending…" : `Get ${planName} free`}</button></div>
    </form>
  );
}

const METHODS = [
  ["card", "Card", "Visa, Mastercard, Apple Pay, Google Pay · by Stripe"],
  ["usdt", "Pay with USDT (TRC20)", "Send USDT on TRON · confirmed within a few hours"],
  ["ref", "Use our Binance referral link", "Open a Binance account with our link · get the plan free"],
];

// 6 Dec (owner): Billing shows only the plans; clicking one opens this form with the three ways to get it
function PayDialog({ plans, plan, current, address, pending, stripe, binRef, onClose }) {
  const [method, setMethod] = useState(null);
  const [months, setMonths] = useState(1);
  const card = useRef(null);
  const p = plans[plan];
  const total = usd(Math.round(p.price * months * 100) / 100);
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", k);
    card.current?.querySelector("input")?.focus();
    return () => document.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="cx-modal" role="dialog" aria-modal="true" aria-labelledby="pay-h" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cx-modal-card pay-card" ref={card}>
        <div className="pay-head">
          <div>
            <h2 id="pay-h">{current === plan ? `Extend ${p.name}` : `Get ${p.name}`}</h2>
            <span className="hint">${usd(p.price)} / month · {lim(p.groups, "channel", "channels")} · {p.open} open trades</span>
          </div>
          <button className="pay-x" type="button" aria-label="Close" onClick={onClose}>×</button>
        </div>
        {pending && <div className="note info">You already have a payment waiting for confirmation. You can send a new one once it is decided.</div>}
        <div className="pay-opts" role="radiogroup" aria-label="Payment method">
          {METHODS.map(([k, title, sub]) => (
            <div key={k} className={`pay-opt${method === k ? " on" : ""}`}>
              <label className="pay-opt-h">
                <input type="radio" name="pay-method" value={k} checked={method === k} onChange={() => setMethod(k)} />
                <span className="pay-opt-t"><b>{title}</b><span className="hint">{sub}</span></span>
              </label>
              {method === k && (k === "card" ? <CardPay total={total} months={months} setMonths={setMonths} stripe={stripe} />
                : k === "usdt" ? <UsdtPay plan={plan} total={total} months={months} setMonths={setMonths} address={address} pending={pending} />
                : <BinanceRef plan={plan} planName={p.name} binRef={binRef} pending={pending} />)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function BillingClient({ plans, current, address, pending, referral, stripe = false, binRef = null }) {
  const [open, setOpen] = useState(null);
  return (
    <>
      <section className="panel">
        <div className="panel-h"><h2>Choose a plan</h2><span className="hint">Click a plan to pay or get it free</span></div>
        <div className="plans">
          {Object.entries(plans).filter(([k]) => k !== "none").map(([k, p]) => (
            <button key={k} type="button" className={`plan${current === k ? " on" : ""}`} onClick={() => setOpen(k)} style={{ textAlign: "left", background: "var(--surface)", cursor: "pointer", color: "var(--text)", font: "inherit" }} aria-haspopup="dialog">
              <b style={{ fontFamily: "var(--font-display)", fontSize: "1.15rem" }}>{p.name}{current === k ? " · your plan" : ""}</b>
              <div className="price">${usd(p.price)}<small> / month</small></div>
              <ul><li>{lim(p.groups, "channel", "channels")}</li><li>{lim(p.exchanges, "exchange account", "exchange accounts")}</li><li>{p.open} open trades at a time</li></ul>
              <span className="plan-cta">{current === k ? "Extend" : `Choose ${p.name}`} →</span>
            </button>
          ))}
        </div>
        {pending && <div className="note info" style={{ margin: "0 20px 20px" }}>Your payment is waiting for confirmation. Your plan switches on as soon as it is confirmed (usually within a few hours).</div>}
      </section>
      {open && <PayDialog plans={plans} plan={open} current={current} address={address} pending={pending} stripe={stripe} binRef={binRef} onClose={() => setOpen(null)} />}
      <Referral referral={referral} />
    </>
  );
}
