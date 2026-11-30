"use client";
// 1 Dec: Manual trade (like Cornix's manual entry). The text is read in the browser as it is typed, with the same parser
// the server uses, so the preview shows exactly what will be placed; the server reads it again before queuing it.
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { exchangeMeta, FUTURES_IDS } from "@/lib/exchanges/list";
import { parseManual } from "@/lib/parser";

async function api(path, method = "GET", body) {
  const r = await fetch(path, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  return { ok: !!r && r.ok, ...j, error: j.error || (!r ? "Could not reach Copixio. Try again." : undefined) };
}

const EXAMPLES = [
  "BTC/USDT LONG\nEntry: 64000 - 64500\nTP1: 66000\nTP2: 68000\nSL: 62500",
  "$SOL long\nEntry: market\nTarget: 160\nStop: 140",
  "ETH short\nEntry 3000\nTP 2850\nSL 3100",
];
const SL_FALLBACK = 3, TP_FALLBACK = 4; // the hidden group's defaults (lib/models.js GroupSchema)
const n = (x) => (x == null ? "" : Number(x).toLocaleString("en-US", { maximumFractionDigits: 10 }));
const exLabel = (x) => `${exchangeMeta(x.exchange).name}${x.env === "demo" ? " · demo" : ""}${x.label ? ` · ${x.label}` : ""}`;
const OUTCOME = { traded: ["ok", "Placed"], skipped: ["wait", "Skipped"], error: ["bad", "Failed"], queued: ["info", "Queued"], processing: ["info", "Placing…"], not_a_signal: ["bad", "Not read"] };

function Seg({ value, onChange, options }) {
  return <div className="seg">{options.map(([v, l]) => <button key={v} type="button" className={value === v ? "on" : ""} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}</div>;
}

function Preview({ p, market }) {
  if (!p) return <div className="mt-prev empty"><b>Nothing to read yet</b><span>Write the coin, long or short, and the levels. Entry is optional: without one the bot buys at the market price.</span></div>;
  if (!p.ok) return <div className="mt-prev"><div className="note bad" role="status">Not a trade yet: {p.reason}.</div></div>;
  const long = p.side === "long";
  const entry = p.entryLow && p.entryHigh && p.entryLow !== p.entryHigh ? `${n(p.entryLow)} – ${n(p.entryHigh)}` : p.entryLow ? n(p.entryLow) : null;
  const rows = [
    ["Coin", <b key="c" className="num">{p.base}{p.fx ? "" : "/USDT"}</b>],
    ["Direction", <span key="d" className={`pill ${long ? "ok" : "bad"}`}>{long ? "Long (buy)" : "Short (sell)"}</span>],
    ["Entry", <span key="e" className="num">{p.market && !entry ? "Market price, now" : entry}{p.market && entry ? <span className="hint"> · buys now while the price is near it</span> : null}</span>],
    ["Stop loss", p.stop ? <span key="s" className="num neg">{n(p.stop)}</span> : <span key="s" className="hint">None in the text: {SL_FALLBACK}% {long ? "below" : "above"} the {long ? "buy" : "sell"} price</span>],
    ["Targets", p.targets?.length ? <span key="t" className="num">{p.targets.map(n).join(" · ")}</span> : <span key="t" className="hint">None in the text: {TP_FALLBACK}% {long ? "above" : "below"} the {long ? "buy" : "sell"} price</span>],
  ];
  return (
    <div className="mt-prev">
      <dl className="mt-dl">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {!long && market === "spot" && <div className="note bad" role="status">A short can only be opened on futures. Choose Futures above.</div>}
    </div>
  );
}

export default function ManualTrade({ exchanges }) {
  const [text, setText] = useState("");
  const [exchangeId, setExchangeId] = useState(exchanges[0]?.id || "");
  const [market, setMarket] = useState("spot");
  const [sizeUsdt, setSize] = useState(20);
  const [leverage, setLev] = useState(5);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [recent, setRecent] = useState([]);
  const poll = useRef(null);

  const conn = exchanges.find((x) => x.id === exchangeId);
  const isMt5 = conn?.exchange === "mt5";
  const canFutures = conn && FUTURES_IDS.includes(conn.exchange);
  const parsed = useMemo(() => (text.trim().length >= 3 ? parseManual(text) : null), [text]);
  const ready = parsed?.ok && conn && !busy && !(!isMt5 && market === "spot" && parsed.side === "short") && !(market === "futures" && !canFutures && !isMt5);

  useEffect(() => {
    api("/api/manual").then((j) => {
      if (!j.ok) return;
      setRecent(j.recent || []);
      const s = j.settings;
      if (s) {
        if (exchanges.some((x) => x.id === s.exchangeId)) setExchangeId(s.exchangeId);
        setMarket(s.market); setSize(s.sizeUsdt); setLev(s.leverage);
      }
    });
    return () => clearTimeout(poll.current);
  }, [exchanges]);

  function follow(id, tries = 0) {
    poll.current = setTimeout(async () => {
      const j = await api(`/api/manual?id=${id}`);
      const e = j.entry;
      if (e) setRecent((r) => [e, ...r.filter((x) => x.id !== e.id)].slice(0, 15));
      if (e && !["queued", "processing"].includes(e.outcome)) {
        setBusy(false);
        if (e.outcome === "traded") setMsg({ bad: false, text: "Placed. It is in Trades now.", link: true });
        else setMsg({ bad: true, text: `${e.outcome === "skipped" ? "Skipped" : "Not placed"}: ${e.reason || "no reason given"}.` });
        return;
      }
      if (tries >= 40) { setBusy(false); setMsg({ bad: true, text: "Still waiting for the exchange. Check Trades in a minute; the bot keeps going." }); return; }
      follow(id, tries + 1);
    }, 1500);
  }

  async function place() {
    if (!ready) return;
    if (conn.env !== "demo" && !window.confirm(`Place this ${parsed.side} on ${parsed.base} with real money on ${exLabel(conn)}?`)) return;
    setBusy(true); setMsg({ bad: false, text: "Sending to the bot…" });
    const j = await api("/api/manual", "POST", { text, exchangeId, market: isMt5 ? "spot" : market, sizeUsdt: Number(sizeUsdt), leverage: Number(leverage) });
    if (!j.ok) { setBusy(false); setMsg({ bad: true, text: j.error }); return; }
    setRecent((r) => [j.entry, ...r].slice(0, 15));
    setMsg({ bad: false, text: `Placing ${parsed.base} on ${exLabel(conn)}…` });
    follow(j.entry.id);
  }

  if (!exchanges.length) {
    return <div className="panel"><div className="empty"><b>Connect an exchange first</b><span>Manual trades are placed on one of your exchange accounts.</span><Link className="btn btn-ink" href="/app/connections">Connections</Link></div></div>;
  }

  return (
    <>
      <div className="panel mt-grid">
        <div className="mt-col">
          <label className="lab" htmlFor="mt-text">Signal</label>
          <textarea id="mt-text" className="input mt-text" rows={8} value={text} spellCheck={false} maxLength={2000}
            placeholder={"BTC/USDT LONG\nEntry: 64000 - 64500\nTP1: 66000\nTP2: 68000\nSL: 62500"} onChange={(e) => { setText(e.target.value); setMsg(null); }} />
          <div className="mt-ex"><span className="hint">Examples:</span>{EXAMPLES.map((x) => <button key={x} type="button" className="btn btn-line sm" onClick={() => { setText(x); setMsg(null); }}>{x.split("\n")[0]}</button>)}</div>

          <div className="mt-row">
            <div className="field"><label htmlFor="mt-ex">Trade on</label>
              <select id="mt-ex" className="input" value={exchangeId} onChange={(e) => setExchangeId(e.target.value)}>
                {exchanges.map((x) => <option key={x.id} value={x.id}>{exLabel(x)}</option>)}
              </select>
            </div>
            {!isMt5 && <div className="field"><label>Market</label><Seg value={market} onChange={setMarket} options={[["spot", "Spot"], ["futures", "Futures"]]} /></div>}
          </div>
          {!isMt5 && market === "futures" && !canFutures && <span className="hint neg">Futures are not available on this exchange in Copixio yet (Binance, KuCoin, OKX, Bitget and HTX are).</span>}
          <div className="mt-row">
            {!isMt5 && <div className="field"><label htmlFor="mt-size">{market === "futures" ? "Margin" : "Size"}</label>
              <div className="input-group"><input id="mt-size" className="input num" type="number" min="1" step="1" value={sizeUsdt} onChange={(e) => setSize(e.target.value)} /><span className="suffix">USDT</span></div></div>}
            {!isMt5 && market === "futures" && <div className="field"><label htmlFor="mt-lev">Leverage</label>
              <div className="input-group"><input id="mt-lev" className="input num" type="number" min="1" max="20" step="1" value={leverage} onChange={(e) => setLev(e.target.value)} /><span className="suffix">x</span></div></div>}
          </div>
          {isMt5 && <span className="hint">MetaTrader 5: placed through your terminal with the Copixio EA, 0.01 lots.</span>}
        </div>

        <div className="mt-col">
          <span className="lab">What the bot will place</span>
          <Preview p={parsed} market={isMt5 ? "mt5" : market} />
          <button type="button" className="btn btn-cta mt-go" disabled={!ready} onClick={place}>
            {busy ? "Placing…" : parsed?.ok ? `Place ${parsed.side === "long" ? "long" : "short"} ${parsed.base}` : "Place trade"}
          </button>
          {msg && <div className={`note ${msg.bad ? "bad" : "ok"}`} role="status">{msg.text}{msg.link && <> <Link className="btn-text" href="/app/trades">Open Trades</Link></>}</div>}
          <span className="hint">The exchange&apos;s own minimum and your plan&apos;s open-trade limit apply. Targets are sold in equal parts; after the first one the stop moves to the entry.</span>
        </div>
      </div>

      <div className="panel" style={{ marginTop: 20 }}>
        <div className="panel-h"><h2>Your manual trades</h2></div>
        {recent.length === 0 ? <div className="empty"><b>None yet</b><span>Trades you place here are listed with what happened to them.</span></div> : (
          <div className="tbl"><table>
            <thead><tr><th>When (UTC)</th><th>Signal</th><th>Result</th></tr></thead>
            <tbody>{recent.map((e) => {
              const [tone, label] = OUTCOME[e.outcome] || ["info", e.outcome];
              return (
                <tr key={e.id}>
                  <td className="num">{new Date(e.at).toISOString().slice(5, 16).replace("T", " ")}</td>
                  <td><b>{e.parsed ? `${e.parsed.base} ${e.parsed.side}` : "—"}</b><div className="hint mt-clip">{e.text.split("\n").join(" · ")}</div></td>
                  <td><span className={`pill ${tone}`}>{label}</span>{e.reason && e.outcome !== "traded" ? <div className="hint">{e.reason}</div> : null}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
