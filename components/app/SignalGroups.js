"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { exchangeMeta, FUTURES_IDS } from "@/lib/exchanges/list";

async function api(path, method = "GET", body) {
  const r = await fetch(path, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  return { ok: !!r && r.ok, ...j, error: j.error || (!r ? "Could not reach Copixio. Try again." : undefined) };
}
const TONES = ["#24548F", "#0F7B4A", "#8C6115", "#6B4FA0", "#A0412D", "#1F7A8C", "#5A6B7B"];
const tone = (s) => TONES[[...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % TONES.length];
const initials = (t) => String(t || "?").replace(/[^\p{L}\p{N} ]/gu, "").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "#";
const Avatar = ({ title, size = 36 }) => <span className="av" style={{ background: tone(title), width: size, height: size }} aria-hidden="true">{initials(title)}</span>;

const DEFAULTS = { sizeMode: "fixed", sizeUsdt: 20, sizePercent: 5, maxOpen: 3, slMode: "signal", slPercent: 3, tpMode: "signal", tpPercent: 4, tpSplit: "even", moveSlToEntry: true, dailyLossUsdt: 0, weeklyLossUsdt: 0, monthlyLossUsdt: 0, maxEntryGapPct: 1, entryWaitHours: 24, senderMode: "all", senders: [], market: "spot", notOnSpot: "futures", leverage: 5, lots: 0.01, riskUsd: 0 };
const MARKET_HINT = {
  spot: "Long (buy) signals are bought on spot. Short signals are skipped.",
  futures: "Long and short signals are opened on USDT futures with your leverage, isolated margin.",
  both: "A long signal is bought on spot AND opened on futures (two trades). A short signal goes to futures.",
};

function Seg({ value, onChange, options }) {
  return (
    <div className="seg">{options.map(([v, l]) => <button key={v} type="button" className={value === v ? "on" : ""} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}</div>
  );
}

function MtSize({ g, set }) {
  return (
    <>
      <div className="field"><label>Lot size</label><input className="input num" type="number" min="0.01" step="0.01" value={g.lots} onChange={set("lots")} aria-label="Lot size" /><span className="hint">Fixed lots per trade (0.01 = micro lot). Used when the risk below is 0.</span></div>
      <div className="field"><label>Or risk per trade</label><input className="input num" type="number" min="0" step="1" value={g.riskUsd} onChange={set("riskUsd")} aria-label="Risk per trade" /><span className="hint">In your account currency. 0 = use the lot size. Otherwise the EA sizes the lots so the stop loss loses this much.</span></div>
    </>
  );
}

// ---------------------------------------------------------------- 1 Dec (Phase 3): who may post signals in this group
function Senders({ group, g, set }) {
  const [people, setPeople] = useState(null);
  useEffect(() => {
    if (g.senderMode !== "selected" || people) return;
    let live = true;
    api(`/api/groups/${group.id}/senders`).then((j) => { if (live) setPeople(j.ok ? j.senders : []); });
    return () => { live = false; };
  }, [g.senderMode, group.id, people]);
  const chosen = new Set(g.senders || []);
  const toggle = (id) => set("senders")(chosen.has(id) ? [...chosen].filter((x) => x !== id) : [...chosen, id]);
  const known = new Map((people || []).map((p) => [p.id, p]));
  for (const id of chosen) if (!known.has(id)) known.set(id, { id, name: `User ${id}`, n: 0 });
  return (
    <section className="rsec">
      <div className="rsec-t"><b>Who can post signals</b><span className="hint">Messages from anyone else are shown in the signal log but never traded.</span></div>
      <div className="rsec-b">
        <Seg value={g.senderMode} onChange={set("senderMode")} options={[["all", "Everyone"], ["admins", "Admins only"], ["selected", "Chosen people"]]} />
        {g.senderMode === "admins" && <span className="hint">Only the group&apos;s admins{group.source === "discord" ? " (and the posts Discord brings in through Follow)" : " (and the channel's own posts)"} can trigger a trade.</span>}
        {g.senderMode === "selected" && (
          people === null ? <span className="hint">Loading the people who posted here…</span> : known.size === 0 ? <span className="hint">Nobody has posted in this group since you added it. Come back after the first messages arrive.</span> : (
            <ul className="snd-list">{[...known.values()].map((p) => (
              <li key={p.id}><label className="check"><input type="checkbox" checked={chosen.has(p.id)} onChange={() => toggle(p.id)} />{p.name}{p.n ? <span className="hint"> · {p.n} message{p.n === 1 ? "" : "s"}</span> : null}</label></li>
            ))}</ul>
          )
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- 3 Dec (owner): slippage protection, confirmed once per group
function SlipNote({ value, wait, isMt5, busy, onChange, onCancel, onConfirm }) {
  const [ok, setOk] = useState(false);
  const pct = Number(value);
  const valid = value !== "" && Number.isFinite(pct) && pct >= 0 && pct <= 50;
  useEffect(() => {
    const esc = (e) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onCancel]);
  return (
    <div className="cx-modal" role="dialog" aria-modal="true" aria-labelledby="slip-h" onClick={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="cx-modal-card">
        <h2 id="slip-h">Slippage protection</h2>
        <p><b>What it is.</b> A signal gives an entry price. By the time the bot reads it, the price may already have moved. Slippage protection stops the bot from buying a move that already happened.</p>
        <p><b>How it works.</b> If the price is within <b>{valid ? pct : "–"}%</b> of the signal&apos;s entry, the bot enters. If it already ran further than that, the bot does not buy at that price.{!isMt5 && Number(wait) > 0 ? <> It waits up to {wait} hours for the price to come back within {valid ? pct : "–"}% and enters then; otherwise the signal is skipped.</> : " The signal is skipped."}</p>
        <p><b>Why keep it.</b> Buying late means a worse entry, a smaller distance to the targets and a bigger distance to the stop loss. A small limit protects you from chasing pumps.</p>
        <div className="field">
          <label htmlFor="slip-pct">Maximum distance from the entry</label>
          <div className="input-group"><input id="slip-pct" className="input num" type="number" min="0" max="50" step="0.1" value={value} onChange={onChange} /><span className="suffix">%</span></div>
          <span className="hint">Default 1%. A larger number takes more late entries; 0 means the bot always enters, at any price.{isMt5 ? " For forex and gold use a small number such as 0.3." : ""}</span>
        </div>
        <p className="hint">Slippage protection reduces risk but cannot remove it: in a fast market the order can still fill at a worse price.</p>
        <label className="check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />I understand how slippage protection works for this group.</label>
        <div className="cx-modal-actions">
          <button className="btn btn-line" type="button" onClick={onCancel}>Cancel</button>
          <button className="btn btn-ink" type="button" disabled={!ok || !valid || busy} onClick={onConfirm}>{busy ? "Saving…" : `Confirm ${valid ? pct : ""}% and start trading`}</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the rules of one group
function Rules({ group, exchanges, onSaved, onRemoved }) {
  const [g, setG] = useState({ ...DEFAULTS, ...group, exchangeId: group.exchangeId || exchanges[0]?.id || "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [slipAsk, setSlipAsk] = useState(false); // 3 Dec: the slippage protection note, shown before the first start
  const isMt5 = exchanges.find((x) => x.id === g.exchangeId)?.exchange === "mt5";
  const set = (k) => (v) => { setG((x) => ({ ...x, [k]: v?.target ? (v.target.type === "checkbox" ? v.target.checked : v.target.value) : v })); setDirty(true); };

  async function save(enabled, slipAck = false) {
    const slipOk = g.slipAck && Number(g.slipAckPct) === Number(g.maxEntryGapPct); // confirmed for this very limit
    if (enabled && !slipOk && !slipAck) { setSlipAsk(true); return; }
    const nums = ["sizeUsdt", "sizePercent", "maxOpen", "slPercent", "tpPercent", "dailyLossUsdt", "weeklyLossUsdt", "monthlyLossUsdt", "maxEntryGapPct", "entryWaitHours", "leverage", "lots", "riskUsd"];
    const fail = (text) => { setSlipAsk(false); setMsg({ bad: true, text }); }; // the note would hide the error
    if (g.senderMode === "selected" && !(g.senders || []).length) return fail("Pick at least one person under “Who can post signals”, or choose Everyone.");
    if (nums.some((k) => g[k] === "" || g[k] === null || Number.isNaN(Number(g[k])))) return fail("Fill in every number (use 0 for “no limit”).");
    setBusy(true); setMsg(null);
    const { id, chatId, title, kind, ...rules } = g; // eslint-disable-line no-unused-vars
    const j = await api(`/api/groups/${group.id}`, "PUT", { ...rules, enabled, slipAck });
    setBusy(false);
    if (!j.ok && j.needSlipAck) { setSlipAsk(true); return; }
    if (!j.ok) return fail(j.error);
    setSlipAsk(false);
    setG((x) => ({ ...x, ...j.group })); setDirty(false); onSaved(j.group);
    setMsg({ bad: false, text: j.group.enabled ? "Saved. This group is trading." : "Saved. This group is switched off." });
  }
  async function remove() {
    if (!window.confirm(`Stop following “${group.title}”?`)) return;
    const j = await api(`/api/groups/${group.id}`, "DELETE");
    if (j.ok) onRemoved(group.id); else setMsg({ bad: true, text: j.error });
  }

  return (
    <div className="rules">
      <div className="rules-h">
        <Avatar title={group.title} size={44} />
        <div className="row-main"><h3>{group.title}</h3><span className="hint">{group.source === "discord" ? "Discord channel" : group.kind === "channel" ? "Channel" : "Group"}</span></div>
        <span className={`pill ${g.enabled ? "ok" : "wait"}`}>{g.enabled ? "Trading" : "Off"}</span>
      </div>

      <section className="rsec">
        <div className="rsec-t"><b>Trade on</b><span className="hint">Which account this group&apos;s signals use.</span></div>
        <div className="rsec-b">
          <select className="input" value={g.exchangeId} onChange={set("exchangeId")} aria-label="Exchange account">
            {exchanges.length === 0 && <option value="">Connect an exchange first</option>}
            {exchanges.map((x) => <option key={x.id} value={x.id}>{exchangeMeta(x.exchange).name}{x.env === "demo" ? " · demo" : ""}{x.label ? ` · ${x.label}` : ""}</option>)}
          </select>
        </div>
      </section>

      {isMt5 ? (
        <section className="rsec">
          <div className="rsec-t"><b>MetaTrader 5</b><span className="hint">Forex, gold, indices, crypto CFDs.</span></div>
          <div className="rsec-b"><span className="hint">Long and short signals are both traded, one position per signal. The stop loss and the first target are set on the position at your broker. A crypto signal (BTC) goes to the broker&apos;s CFD (BTCUSD). Your MetaTrader 5 terminal with the Copixio EA must be running.</span></div>
        </section>
      ) : (
      <section className="rsec">
        <div className="rsec-t"><b>Market</b><span className="hint">Spot, futures, or both.</span></div>
        <div className="rsec-b two">
          <div className="field"><label>Trade signals on</label>
            <Seg value={g.market} onChange={set("market")} options={[["spot", "Spot"], ["futures", "Futures"], ["both", "Both"]]} />
            <span className="hint">{MARKET_HINT[g.market]}</span>
            {g.market === "spot" && (
              <>
                <label style={{ marginTop: 12 }}>If the coin is not on spot</label>
                <Seg value={g.notOnSpot} onChange={set("notOnSpot")} options={[["futures", "Open on futures"], ["skip", "Skip"]]} />
                <span className="hint">{g.notOnSpot === "futures" ? "Many new coins are only on futures. A long signal for one is opened on USDT futures with the leverage below." : "Signals for coins that are not on spot are skipped and shown in the signal log."}</span>
              </>
            )}
            {g.market !== "spot" && exchanges.length > 0 && !FUTURES_IDS.includes(exchanges.find((x) => x.id === g.exchangeId)?.exchange) && (
              <span className="hint" style={{ color: "var(--loss)" }}>Futures are not available on this exchange in Copixio yet (Binance, KuCoin, OKX, Bitget and HTX are).</span>
            )}
          </div>
          {(g.market !== "spot" || g.notOnSpot === "futures") && (
            <div className="field"><label>Leverage (futures)</label>
              <div className="input-group"><input className="input num" type="number" min="1" max="20" step="1" value={g.leverage} onChange={set("leverage")} aria-label="Futures leverage" /><span className="suffix">x</span></div>
              <span className="hint">Isolated margin. The size per trade is your margin; the position is size × leverage. A stop past the liquidation price is skipped.</span>
            </div>
          )}
        </div>
      </section>)}

      <section className="rsec">
        <div className="rsec-t"><b>Position size</b><span className="hint">How much each trade from this group uses.</span></div>
        <div className="rsec-b two">
          {isMt5 && <MtSize g={g} set={set} />}
          {!isMt5 && <div className="field"><label>Size per trade</label>
            <div className="input-group">
              <Seg value={g.sizeMode} onChange={set("sizeMode")} options={[["fixed", "USDT"], ["percent", "% of free"]]} />
              {g.sizeMode === "fixed" ? <input className="input num" type="number" min="1" step="1" value={g.sizeUsdt} onChange={set("sizeUsdt")} aria-label="USDT per trade" />
                : <input className="input num" type="number" min="0.1" step="0.1" value={g.sizePercent} onChange={set("sizePercent")} aria-label="Percent of free USDT" />}
            </div></div>}
          <div className="field"><label>Max open trades</label><input className="input num" type="number" min="1" max="100" value={g.maxOpen} onChange={set("maxOpen")} aria-label="Max open trades" /></div>
        </div>
      </section>

      <section className="rsec">
        <div className="rsec-t"><b>Stop loss</b><span className="hint">Placed on the exchange right after the buy.</span></div>
        <div className="rsec-b two">
          <div className="field"><label>Stop from</label><Seg value={g.slMode} onChange={set("slMode")} options={[["signal", "The signal"], ["percent", "My own %"]]} /></div>
          <div className="field"><label>{g.slMode === "signal" ? "If the signal has none: % below entry" : "% below entry"}</label><input className="input num" type="number" min="0.1" step="0.1" value={g.slPercent} onChange={set("slPercent")} aria-label="Stop loss percent below entry" /></div>
          {!isMt5 && <label className="check span2"><input type="checkbox" checked={!!g.moveSlToEntry} onChange={set("moveSlToEntry")} />After the first target, move the stop to the entry price (break-even)</label>}
        </div>
      </section>

      <section className="rsec">
        <div className="rsec-t"><b>Take profit</b><span className="hint">Sold at market when the price reaches each target.</span></div>
        <div className="rsec-b two">
          <div className="field"><label>Targets from</label><Seg value={g.tpMode} onChange={set("tpMode")} options={[["signal", "The signal"], ["percent", "My own %"]]} /></div>
          {g.tpMode === "percent"
            ? <div className="field"><label>% above entry</label><input className="input num" type="number" min="0.1" step="0.1" value={g.tpPercent} onChange={set("tpPercent")} aria-label="Take profit percent above entry" /></div>
            : <div className="field"><label>Sell over the targets</label>
                <select className="input" value={g.tpSplit} onChange={set("tpSplit")} aria-label="How to sell over the targets"><option value="even">Evenly over all targets</option><option value="half">Half at TP1, rest at the last</option><option value="first">Everything at TP1</option></select></div>}
        </div>
      </section>

      <section className="rsec">
        <div className="rsec-t"><b>Entry</b><span className="hint">How the bot gets in. Slippage protection.</span></div>
        <div className="rsec-b two">
          <div className="field"><label>Don&apos;t buy if the price ran past the entry by</label><div className="input-group"><input className="input num" type="number" min="0" step="0.1" value={g.maxEntryGapPct} onChange={set("maxEntryGapPct")} aria-label="Slippage limit in percent" /><span className="suffix">%</span></div><span className="hint">{isMt5 ? "For forex and gold use a small number such as 0.3." : "Avoids buying a pump that already happened. 0 = always enter."}</span></div>
          {!isMt5 && <div className="field"><label>Wait for the entry up to</label><div className="input-group"><input className="input num" type="number" min="0" max="168" step="1" value={g.entryWaitHours} onChange={set("entryWaitHours")} aria-label="Hours to wait for the entry" /><span className="suffix">hours</span></div><span className="hint">{Number(g.entryWaitHours) > 0 ? "If the price ran away, the bot enters when it comes back. Breakout signals (“buy stop”, “long above”) enter when the price breaks the level. 0 = skip instead." : "Signals whose price ran away are skipped."}</span></div>}
        </div>
      </section>

      <section className="rsec">
        <div className="rsec-t"><b>Loss limits</b><span className="hint">This group stops opening trades when its closed trades lose this much (UTC). 0 = no limit.</span></div>
        <div className="rsec-b three">
          <div className="field"><label>Per day</label><div className="input-group"><input className="input num" type="number" min="0" step="1" value={g.dailyLossUsdt} onChange={set("dailyLossUsdt")} aria-label="Daily loss limit in USDT" /><span className="suffix">USDT</span></div></div>
          <div className="field"><label>Per week</label><div className="input-group"><input className="input num" type="number" min="0" step="1" value={g.weeklyLossUsdt} onChange={set("weeklyLossUsdt")} aria-label="Weekly loss limit in USDT" /><span className="suffix">USDT</span></div></div>
          <div className="field"><label>Per month</label><div className="input-group"><input className="input num" type="number" min="0" step="1" value={g.monthlyLossUsdt} onChange={set("monthlyLossUsdt")} aria-label="Monthly loss limit in USDT" /><span className="suffix">USDT</span></div></div>
          <span className="hint span3">Limits for your whole account and the kill switch are on the <a className="btn-text" href="/app/risk">Risk &amp; safety</a> page.</span>
        </div>
      </section>

      <Senders group={group} g={g} set={set} />

      <p className="hint" style={{ padding: "0 22px" }}>{isMt5 ? "MetaTrader 5: the order goes to your own terminal through the Copixio EA. Keep the terminal running; the stop loss and target stay on the broker even if it is closed." : g.market === "spot" ? "Spot trading: only long (buy) signals are traded. Short signals are skipped and shown in the signal log." : "Futures: for a short, the stop sits above the entry and the targets below it. The bot watches the stop every few seconds and closes at market."}</p>
      {msg && <div className={`note ${msg.bad ? "bad" : "ok"}`} role="status" style={{ margin: "0 22px" }}>{msg.text}</div>}

      {slipAsk && <SlipNote value={g.maxEntryGapPct} wait={g.entryWaitHours} isMt5={isMt5} busy={busy} onChange={set("maxEntryGapPct")}
        onCancel={() => setSlipAsk(false)} onConfirm={() => save(true, true)} />}

      <footer className="rules-f">
        <button className="btn-text danger" type="button" onClick={remove}>Stop following</button>
        <div className="actions">
          {g.enabled && <button className="btn btn-line" type="button" disabled={busy} onClick={() => save(false)}>Switch off</button>}
          <button className="btn btn-ink" type="button" disabled={busy || exchanges.length === 0} onClick={() => save(true)}>{busy ? "Saving…" : g.enabled ? (dirty ? "Save changes" : "Saved") : "Save and start trading"}</button>
        </div>
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------- 1 Dec: link a Discord channel (bot + Follow + one-time code)
function DiscordLinker({ onAdd }) {
  const [info, setInfo] = useState(null);
  const [code, setCode] = useState(null);
  const [state, setState] = useState(null); // waiting | linked | expired | error
  const [err, setErr] = useState(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { let live = true; api("/api/discord").then((j) => { if (live) { if (j.ok) setInfo(j); else setErr(j.error); } }); return () => { live = false; }; }, []);
  useEffect(() => {
    if (!code || state !== "waiting") return;
    let n = 0;
    const t = setInterval(async () => {
      n++;
      const j = await api(`/api/discord?code=${encodeURIComponent(code)}`);
      if (j.status === "linked") { clearInterval(t); setState("linked"); if (j.group) onAdd(j.group); }
      else if (j.status === "error") { clearInterval(t); setState("error"); setErr(j.error); }
      else if (j.status === "expired" || n > 450) { clearInterval(t); setState("expired"); }
    }, 2000);
    return () => clearInterval(t);
  }, [code, state, onAdd]);
  async function getCode() {
    setErr(null); setCopied(false);
    const j = await api("/api/discord", "POST");
    if (!j.ok) return setErr(j.error);
    setCode(j.code); setState("waiting");
  }
  async function copy() { try { await navigator.clipboard.writeText(code); setCopied(true); } catch { /* select it by hand */ } }
  if (!info && !err) return <p className="hint">Loading…</p>;
  if (info && !info.ready) return <div className="note warn" role="status">Discord opens as soon as it is switched on for Copixio.</div>;
  return (
    <div className="dc-link">
      <ol className="dc-steps">
        <li><b>Add the Copixio bot to your own Discord server.</b> Make a free server if you have none.
          {info?.invite && <div><a className="btn btn-line sm" href={info.invite} target="_blank" rel="noopener noreferrer">Add Copixio bot</a></div>}</li>
        <li><b>Follow the signal channel into your server.</b> In the signal community, open its announcement channel, press <i>Follow</i> and choose your server and a channel in it. New signals then appear in your channel.</li>
        <li><b>Post this code in that channel.</b> The bot answers “Linked”, and the channel shows up here.
          <div className="dc-code-row">
            {code ? <><code className="dc-code">{code}</code><button className="btn-text" type="button" onClick={copy}>{copied ? "Copied" : "Copy"}</button></>
              : <button className="btn btn-ink sm" type="button" onClick={getCode}>Get a code</button>}
          </div>
          {state === "waiting" && <span className="hint" role="status">Waiting for the code in your channel… It works for 15 minutes.</span>}
          {state === "linked" && <span className="pill ok">Linked. Set its rules on the left.</span>}
          {state === "expired" && <span className="hint">That code expired. <button className="btn-text" type="button" onClick={getCode}>Get a new one</button></span>}
        </li>
      </ol>
      {err && <div className="note bad" role="alert">{err}</div>}
      <p className="hint">Only channels you can post in can be linked. Copixio never logs in to your Discord account.</p>
    </div>
  );
}

// ---------------------------------------------------------------- picker of the user's Telegram chats
function Picker({ onAdd, onClose, telegram = true, discord = false }) {
  const [tab, setTab] = useState(telegram ? "telegram" : "discord");
  if (tab === "discord") return (
    <div className="picker" role="region" aria-label="Add a Discord channel" ref={(el) => el?.scrollIntoView?.({ block: "nearest" })}>
      <div className="picker-h"><b>Add a Discord channel</b><button className="btn-text" type="button" onClick={onClose}>Done</button></div>
      {telegram && discord && <Seg value={tab} onChange={setTab} options={[["telegram", "Telegram"], ["discord", "Discord"]]} />}
      <DiscordLinker onAdd={onAdd} />
    </div>
  );
  return <TelegramPicker onAdd={onAdd} onClose={onClose} tabs={discord ? <Seg value={tab} onChange={setTab} options={[["telegram", "Telegram"], ["discord", "Discord"]]} /> : null} />;
}

function TelegramPicker({ onAdd, onClose, tabs }) {
  const [chats, setChats] = useState(null);
  const [err, setErr] = useState(null);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(null);
  useEffect(() => { let live = true; api("/api/telegram/chats").then((j) => { if (live) { if (j.ok) setChats(j.chats); else setErr(j.error); } }); return () => { live = false; }; }, []);
  const shown = useMemo(() => (chats || []).filter((c) => (c.title || "").toLowerCase().includes(q.toLowerCase())), [chats, q]);
  return (
    <div className="picker" role="region" aria-label="Add groups from Telegram" ref={(el) => el?.scrollIntoView?.({ block: "nearest" })}>
      <div className="picker-h"><b>Your Telegram groups and channels</b><button className="btn-text" type="button" onClick={onClose}>Done</button></div>
      {tabs}
      <input className="input" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      {err && <div className="note bad" role="alert">{err}</div>}
      {!chats && !err && <p className="hint">Loading your chats from Telegram…</p>}
      {chats && (
        <ul className="picker-list">
          {shown.length === 0 && <li className="hint">Nothing matches “{q}”.</li>}
          {shown.map((c) => (
            <li key={c.chatId}>
              <Avatar title={c.title} size={32} />
              <div className="row-main"><b>{c.title}</b><span className="hint">{c.kind === "channel" ? "Channel" : "Group"}</span></div>
              {c.added ? <span className="pill ok">Added</span> : (
                <button className="btn btn-line sm" type="button" disabled={adding === c.chatId} onClick={async () => {
                  setAdding(c.chatId);
                  const j = await api("/api/groups", "POST", { chatId: c.chatId, title: c.title, kind: c.kind });
                  setAdding(null);
                  if (j.ok) { onAdd(j.group); setChats((cs) => cs.map((x) => (x.chatId === c.chatId ? { ...x, added: true } : x))); } else setErr(j.error);
                }}>{adding === c.chatId ? "Adding…" : "Add"}</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function SignalGroups({ initialGroups, exchanges, connected, discord = false, openPicker = false }) {
  const [groups, setGroups] = useState(initialGroups);
  const [sel, setSel] = useState(initialGroups[0]?.id || null);
  // 24 Nov: "Choose signal groups" opens the list of the user's Telegram chats first
  const [picking, setPicking] = useState((connected || discord) && (openPicker || initialGroups.length === 0));
  const on = groups.filter((g) => g.enabled).length;
  const added = useCallback((g) => { setGroups((gs) => (gs.some((x) => x.id === g.id) ? gs : [...gs, g])); setSel(g.id); }, []);

  if (!connected && !discord && groups.length === 0) return (
    <section className="panel"><div className="next-card">
      <div><h2>Connect Telegram first</h2><p>Copixio reads signals from the Telegram groups you choose. Connect your Telegram account, then come back to pick groups.</p></div>
      <a className="btn btn-cta" href="/app/connections">Go to Connections</a>
    </div></section>
  );
  const current = groups.find((g) => g.id === sel);

  return (
    <>
      <div className="grp-bar">
        <span className="hint"><b className="num">{on}</b> trading · <b className="num">{groups.length}</b> followed</span>
        <button className="btn btn-ink" type="button" onClick={() => setPicking(true)}>Add groups</button>
      </div>
      {picking && <Picker telegram={connected} discord={discord} onClose={() => setPicking(false)} onAdd={added} />}
      {groups.length === 0 ? (
        <section className="panel"><div className="empty"><b>No groups yet</b><span>Add the Telegram groups, channels or Discord channels whose signals you want traded.</span></div></section>
      ) : (
        <section className="panel grp-layout">
          <nav className="grp-list" aria-label="Followed groups">
            {groups.map((g) => (
              <button key={g.id} type="button" className={`grp-item${g.id === sel ? " on" : ""}`} onClick={() => setSel(g.id)}>
                <Avatar title={g.title} />
                <span className="row-main"><b>{g.title}</b><span className="hint">{g.enabled ? `${g.sizeMode === "fixed" ? `${g.sizeUsdt} USDT` : `${g.sizePercent}%`} · max ${g.maxOpen}` : "Not trading"}</span></span>
                <span className={`dot ${g.enabled ? "on" : ""}`} aria-label={g.enabled ? "Trading" : "Off"} />
              </button>
            ))}
          </nav>
          {current ? <Rules key={current.id} group={current} exchanges={exchanges}
            onSaved={(ng) => setGroups((gs) => gs.map((x) => (x.id === ng.id ? { ...x, ...ng } : x)))}
            onRemoved={(id) => { setGroups((gs) => { const rest = gs.filter((x) => x.id !== id); setSel(rest[0]?.id || null); return rest; }); }} />
            : <div className="empty"><b>Choose a group</b><span>Select a group on the left to set its rules.</span></div>}
        </section>
      )}
    </>
  );
}
