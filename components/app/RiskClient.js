"use client";
// 1 Dec (Phase 3): Risk & safety -- account loss limits, the kill switch, pause / resume.
import { useState } from "react";

async function api(path, method = "GET", body) {
  const r = await fetch(path, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  return { ok: !!r && r.ok, ...j, error: j.error || (!r ? "Could not reach Copixio. Try again." : undefined) };
}
const usd = (n) => `${n < 0 ? "−" : n > 0 ? "+" : ""}${Math.abs(Number(n || 0)).toFixed(2)}`;

function Meter({ label, pnl, cap }) {
  const lost = Math.max(0, -pnl);
  const pct = cap > 0 ? Math.min(100, (lost / cap) * 100) : 0;
  const hit = cap > 0 && lost >= cap;
  return (
    <div className="rk-meter">
      <div className="rk-meter-h"><span className="lab">{label}</span><b className={`num ${pnl < 0 ? "neg" : pnl > 0 ? "pos" : ""}`}>{usd(pnl)} USDT</b></div>
      <div className="rk-bar" role="img" aria-label={cap > 0 ? `${pct.toFixed(0)}% of the ${cap} USDT limit used` : "No limit"}><span style={{ width: `${pct}%` }} className={hit ? "hit" : pct >= 75 ? "warn" : ""} /></div>
      <span className="hint">{cap > 0 ? (hit ? "Limit reached: no new trades until it resets." : `${(cap - lost).toFixed(2)} USDT left of ${cap}`) : "No limit set"}</span>
    </div>
  );
}

export default function RiskClient({ initial }) {
  const [s, setS] = useState(initial);
  const [lim, setLim] = useState({ day: initial.limits.day, week: initial.limits.week, month: initial.limits.month });
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const [confirm, setConfirm] = useState("");
  const [arming, setArming] = useState(false);

  async function saveLimits(e) {
    e.preventDefault();
    if (["day", "week", "month"].some((k) => lim[k] === "" || Number.isNaN(Number(lim[k])) || Number(lim[k]) < 0)) return setMsg({ bad: true, text: "Use numbers of 0 or more (0 = no limit)." });
    setBusy("limits"); setMsg(null);
    const j = await api("/api/risk", "PUT", lim);
    setBusy(null);
    if (!j.ok) return setMsg({ bad: true, text: j.error });
    setS(j); setMsg({ bad: false, text: "Saved. The limits apply to the next signal." });
  }
  async function kill(e) {
    e.preventDefault();
    setBusy("kill"); setMsg(null);
    const j = await api("/api/risk", "POST", { action: "kill", confirm });
    setBusy(null);
    if (!j.ok) return setMsg({ bad: true, text: j.error });
    setS(j); setArming(false); setConfirm(""); setMsg({ bad: false, text: j.message });
  }
  async function resume() {
    setBusy("resume"); setMsg(null);
    const j = await api("/api/risk", "POST", { action: "resume" });
    setBusy(null);
    if (!j.ok) return setMsg({ bad: true, text: j.error });
    setS(j); setMsg({ bad: false, text: j.message });
  }

  return (
    <div className="rk">
      {msg && <div className={`note ${msg.bad ? "bad" : "ok"}`} role="status">{msg.text}</div>}

      <section className="panel rk-kill">
        <div className="rk-kill-b">
          <div>
            <h2>Kill switch</h2>
            <p className="hint">Stops the bot and closes <b>every</b> open trade at market price right now, on every exchange and on MetaTrader 5. Signals waiting for their entry are dropped. Nothing new opens until you switch the bot back on.</p>
            <p className="rk-state">{s.paused ? <span className="pill bad">Bot paused</span> : <span className="pill ok">Bot on</span>} <span className="hint">{s.open} open trade{s.open === 1 ? "" : "s"} · {s.waiting} waiting for entry{s.killedAt ? ` · last used ${new Date(s.killedAt).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""}</span></p>
          </div>
          <div className="rk-kill-a">
            {!arming ? (
              <button type="button" className="btn rk-red" onClick={() => setArming(true)}>Close all trades now</button>
            ) : (
              <form onSubmit={kill} className="rk-arm">
                <label htmlFor="rk-confirm">Type <b>CLOSE ALL</b> to confirm</label>
                <input id="rk-confirm" className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" autoFocus />
                <div className="actions">
                  <button type="submit" className="btn rk-red" disabled={confirm !== "CLOSE ALL" || busy === "kill"}>{busy === "kill" ? "Closing…" : "Close everything"}</button>
                  <button type="button" className="btn-text" onClick={() => { setArming(false); setConfirm(""); }}>Cancel</button>
                </div>
              </form>
            )}
            {s.paused && <button type="button" className="btn btn-line" disabled={busy === "resume"} onClick={resume}>{busy === "resume" ? "Switching on…" : "Switch the bot back on"}</button>}
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-h"><h2>Account loss limits</h2><span className="hint">All groups together, closed trades, UTC</span></div>
        <div className="rk-meters">
          <Meter label="Today" pnl={s.pnl.day} cap={s.limits.day} />
          <Meter label="This week" pnl={s.pnl.week} cap={s.limits.week} />
          <Meter label="This month" pnl={s.pnl.month} cap={s.limits.month} />
        </div>
        <form className="rk-form" onSubmit={saveLimits}>
          {[["day", "Max loss per day"], ["week", "Max loss per week"], ["month", "Max loss per month"]].map(([k, l]) => (
            <div className="field" key={k}><label htmlFor={`rk-${k}`}>{l}</label>
              <div className="input-group"><input id={`rk-${k}`} className="input num" type="number" min="0" step="1" value={lim[k]} onChange={(e) => setLim((x) => ({ ...x, [k]: e.target.value }))} /><span className="suffix">USDT</span></div></div>
          ))}
          <div className="rk-form-f">
            <span className="hint">0 = no limit. When a limit is reached no new trade opens until the day, week (Monday) or month (the 1st) starts again; open trades keep their stop and targets. Each group can also have its own limits in Signal groups.</span>
            <button type="submit" className="btn btn-ink" disabled={busy === "limits"}>{busy === "limits" ? "Saving…" : "Save limits"}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
