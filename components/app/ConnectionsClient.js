"use client";
import { useEffect, useState } from "react";
import { EXCHANGES, exchangeMeta } from "@/lib/exchanges/list";

// Network drops (VPN, mobile data, a proxy hiccup) are retried a few times before the user sees an error.
// Retries are marked so the server can tell "the first try already went through" from a new request.
async function api(path, method = "GET", body) {
  let r = null;
  for (let i = 0; i < 4 && !r; i++) {
    if (i) await new Promise((res) => setTimeout(res, 1200 * i));
    const send = i && body?.step ? { ...body, retry: true } : body;
    r = await fetch(path, { method, cache: "no-store", headers: send ? { "Content-Type": "application/json" } : undefined, body: send ? JSON.stringify(send) : undefined, signal: AbortSignal.timeout?.(30000) }).catch(() => null);
    if (r && r.status >= 502 && r.status <= 504) r = null; // proxy or restart window: try again
  }
  const j = r ? await r.json().catch(() => ({})) : {};
  return { ok: !!r && r.ok, ...j, error: j.error || (!r ? "Your connection to Copixio dropped. Check your internet (or VPN) and try again." : undefined) };
}
const usd = (n) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// every exchange's name, colours, passphrase need and key guide: lib/exchanges/list.js

// ---------------------------------------------------------------- an exchange tile: accounts + connect form
function ExchangeTile({ kind, accounts, onAdd, onUpdate, onRemove, serverIp, startOpen = false, onClose }) {
  const meta = exchangeMeta(kind);
  const [open, setOpen] = useState(startOpen);
  const close = () => { setOpen(false); if (!accounts.length) onClose?.(); };
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [rowBusy, setRowBusy] = useState(null);
  const [rowMsg, setRowMsg] = useState({});

  async function add(e) {
    e.preventDefault();
    setBusy(true); setErr(null);
    const f = new FormData(e.currentTarget);
    const body = { exchange: kind, label: f.get("label") || "", key: f.get("key"), secret: f.get("secret"), ...(meta.pass ? { passphrase: f.get("passphrase") } : {}) };
    const j = await api("/api/exchanges", "POST", body);
    setBusy(false);
    if (!j.ok) return setErr(j.error);
    onAdd(j.exchange); setOpen(false); onClose?.();
  }
  async function recheck(id) {
    setRowBusy(id);
    const j = await api(`/api/exchanges/${id}`, "POST");
    setRowBusy(null);
    if (j.ok) onUpdate(j.exchange); else setRowMsg((m) => ({ ...m, [id]: j.error }));
  }
  async function remove(id) {
    if (!window.confirm(`Remove this ${meta.name} key? Groups that trade on it are switched off.`)) return;
    setRowBusy(id);
    const j = await api(`/api/exchanges/${id}`, "DELETE");
    setRowBusy(null);
    if (j.ok) onRemove(id); else setRowMsg((m) => ({ ...m, [id]: j.error }));
  }

  return (
    <article className="tile" id={`tile-${kind}`}>
      <header className="tile-h">
        <span className="tile-mark" style={{ background: meta.color, color: meta.ink || "#fff" }} aria-hidden="true">{meta.mark}</span>
        <div><h3>{meta.name}</h3><p className="hint">{meta.demo ? "Spot · live or demo account" : "Spot · live account"}</p></div>
        {accounts.length > 0 ? <span className="pill ok">Connected</span> : <span className="pill info">Not connected</span>}
      </header>

      {accounts.length > 0 && (
        <ul className="acct">
          {accounts.map((x) => (
            <li key={x.id}>
              <div className="row-main">
                <b>{x.label || `${meta.name} account`} <span className={`pill ${x.env === "demo" ? "info" : "ok"}`}>{x.env === "demo" ? "Demo" : "Live"}</span></b>
                <span className="hint">Key {x.keyTail}{x.status === "ok" ? <> · <span className="num">{usd(x.usdtFree)} USDT</span> free</> : ""}</span>
                {x.status === "error" && <span className="hint err" role="alert">{x.lastError}</span>}
                {rowMsg[x.id] && <span className="hint err" role="alert">{rowMsg[x.id]}</span>}
              </div>
              <div className="row-side">
                <button className="btn-text" type="button" disabled={rowBusy === x.id} onClick={() => recheck(x.id)}>{rowBusy === x.id ? "Checking…" : "Test"}</button>
                <button className="btn-text danger" type="button" disabled={rowBusy === x.id} onClick={() => remove(x.id)}>Remove</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {!open ? (
        <div className="tile-f">
          <button className={`btn ${accounts.length ? "btn-line" : "btn-ink"}`} type="button" onClick={() => { setOpen(true); setErr(null); }}>
            {accounts.length ? `Add another ${meta.name} key` : `Connect ${meta.name}`}
          </button>
        </div>
      ) : (
        <div className="tile-form">
          <form className="form-col" onSubmit={add}>
            <div className="field"><label htmlFor={`${kind}-key`}>{meta.keyLabel || "API key"}</label><input className="input mono" id={`${kind}-key`} name="key" autoComplete="off" spellCheck="false" required autoFocus /></div>
            <div className="field"><label htmlFor={`${kind}-secret`}>{meta.secretLabel || "Secret key"}</label>{meta.longSecret
              ? <textarea className="input mono" id={`${kind}-secret`} name="secret" rows={5} autoComplete="off" spellCheck="false" required placeholder="-----BEGIN EC PRIVATE KEY-----" />
              : <input className="input mono" id={`${kind}-secret`} name="secret" type="password" autoComplete="off" required />}</div>
            {meta.pass && <div className="field"><label htmlFor={`${kind}-pass`}>{meta.pass}</label><input className="input" id={`${kind}-pass`} name="passphrase" type="password" autoComplete="off" required /></div>}
            <div className="field"><label htmlFor={`${kind}-label`}>Name <span className="hint">(optional)</span></label><input className="input" id={`${kind}-label`} name="label" maxLength={40} placeholder={meta.demo ? "Main / Demo" : "Main"} /></div>
            {err && <div className="note bad" role="alert">{err}</div>}
            <div className="actions">
              <button className="btn btn-ink" type="submit" disabled={busy}>{busy ? "Testing the key…" : "Test and connect"}</button>
              <button className="btn-text" type="button" onClick={close}>Cancel</button>
            </div>
          </form>
          <aside className="guide">
            <b>Create the key on {meta.name}</b>
            <ol>{meta.guide.map((s) => <li key={s}>{s}</li>)}</ol>
            <div className="ipbox"><span className="hint">Our server IP</span><b className="num">{serverIp}</b></div>
          </aside>
        </div>
      )}
    </article>
  );
}

// ---------------------------------------------------------------- Telegram sign-in by QR code
function QrLogin({ onDone, onCancel }) {
  const [st, setSt] = useState({ status: "idle" });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  async function start() {
    setBusy(true); setErr(null);
    const j = await api("/api/telegram/qr", "POST", { action: "start" });
    setBusy(false);
    if (!j.ok) { setErr(j.error); return; }
    setSt(j);
  }
  // poll while a QR or a password check is pending
  useEffect(() => {
    if (!["waiting", "starting", "checking", "password"].includes(st.status)) return undefined;
    let live = true;
    const t = setInterval(async () => {
      const j = await api("/api/telegram/qr");
      if (!live || !j.ok) return;
      if (j.status === "done") { clearInterval(t); onDone(j.telegram); return; }
      setSt((s) => (s.status === "password" && j.status === "password" && !j.error ? s : j));
    }, 2000);
    return () => { live = false; clearInterval(t); };
  }, [st.status, onDone]);

  async function sendPassword(e) {
    e.preventDefault();
    const password = new FormData(e.currentTarget).get("password");
    setBusy(true); setErr(null);
    const j = await api("/api/telegram/qr", "POST", { action: "password", password });
    setBusy(false);
    if (!j.ok) setErr(j.error); else setSt({ status: "checking" });
  }
  async function cancel() { await api("/api/telegram/qr", "POST", { action: "cancel" }); onCancel(); }

  return (
    <div className="tile-form">
      <div className="form-col">
        {st.status === "idle" && (
          <>
            <p>Sign in by scanning a QR code with the Telegram app on your phone. No phone number or code needed.</p>
            {err && <div className="note bad" role="alert">{err}</div>}
            <div className="actions">
              <button className="btn btn-ink" type="button" disabled={busy} onClick={start}>{busy ? "Preparing the code…" : "Show QR code"}</button>
              <button className="btn-text" type="button" onClick={onCancel}>Cancel</button>
            </div>
          </>
        )}
        {(st.status === "waiting" || st.status === "starting") && (
          <>
            <div className="qr-box">{st.qr ? <img src={st.qr} alt="Telegram login QR code" width="220" height="220" /> : <span className="hint">Preparing the code…</span>}</div>
            <p className="hint" role="status">Waiting for you to scan… The code refreshes by itself. Scan it from inside Telegram (Settings → Devices → Link Desktop Device), not with the phone&apos;s camera app.</p>
            <div className="actions"><button className="btn-text" type="button" onClick={cancel}>Cancel</button></div>
          </>
        )}
        {st.status === "password" && (
          <form onSubmit={sendPassword} className="form-col" style={{ padding: 0 }}>
            <div className="field"><label htmlFor="qr-pw">Two-step verification password</label>
              <input className="input" id="qr-pw" name="password" type="password" autoComplete="current-password" required autoFocus />
              <span className="hint">Scanned. Your account also has a Telegram password{st.hint ? ` (hint: ${st.hint})` : ""}.</span></div>
            {(err || st.error) && <div className="note bad" role="alert">{err || st.error}</div>}
            <div className="actions"><button className="btn btn-ink" type="submit" disabled={busy}>{busy ? "Checking…" : "Sign in"}</button><button className="btn-text" type="button" onClick={cancel}>Cancel</button></div>
          </form>
        )}
        {st.status === "checking" && <p className="hint" role="status">Signing you in…</p>}
        {(st.status === "expired" || st.status === "error" || st.status === "none") && (
          <>
            <div className="note warn" role="alert">{st.status === "expired" || st.status === "none" ? "The QR code expired." : st.error || "Telegram did not accept the sign-in."}</div>
            <div className="actions"><button className="btn btn-ink" type="button" onClick={start}>Show a new QR code</button><button className="btn-text" type="button" onClick={onCancel}>Cancel</button></div>
          </>
        )}
      </div>
      <aside className="guide">
        <b>How to scan</b>
        <ol>
          <li>Open Telegram on your phone.</li>
          <li>Go to <b>Settings → Devices</b>.</li>
          <li>Tap <b>Link Desktop Device</b>.</li>
          <li>Point the camera at this code.</li>
        </ol>
        <p className="hint">Copixio reads only the groups you choose and never sends messages. End the login any time in Telegram → Devices.</p>
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------- the Telegram tile: sign-in by QR code
// 24 Nov: QR only. Telegram silently holds back the login codes it says it sent "in the app" for apps like Copixio
// (the same code from my.telegram.org arrives at once), so the phone-number sign-in was removed from the page.
function TelegramTile({ tg, setTg, groupsHref, hasExchange, configured }) {
  const [open, setOpen] = useState(false);
  const connected = tg.status === "connected";

  async function logout() {
    if (!window.confirm("Disconnect Telegram? Your groups stop trading until you connect again.")) return;
    const j = await api("/api/telegram", "POST", { step: "logout" });
    if (j.ok) setTg({ status: "none" });
  }

  return (
    <article className="tile tile-wide">
      <header className="tile-h">
        <span className="tile-mark" style={{ background: "#2A7DC9" }} aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24"><path d="M3 11.5 20.5 4.5 17.5 20 11 15.5 9.5 19.5 9 14.5 17 7.5 7.5 13.5Z" fill="#fff" /></svg>
        </span>
        <div><h3>Telegram</h3><p className="hint">Reads the signal groups you choose</p></div>
        {connected ? <span className="pill ok">Connected</span> : tg.status === "logged_out" ? <span className="pill bad">Login ended</span> : <span className="pill info">Not connected</span>}
      </header>

      {connected ? (
        <>
          <ul className="acct"><li>
            <div className="row-main"><b>{tg.tgName || "Telegram account"}</b><span className="hint">{tg.phone}</span></div>
            <div className="row-side"><button className="btn-text danger" type="button" onClick={logout}>Disconnect</button></div>
          </li></ul>
          <div className="tile-f"><a className="btn btn-ink" href={groupsHref}>Choose signal groups</a></div>
        </>
      ) : !open ? (
        <div className="tile-f">
          <ul className="trust-list">
            <li>Only the groups you pick are read; private chats never.</li>
            <li>Copixio never sends a message from your account.</li>
            <li>End the login any time, here or in Telegram → Devices.</li>
          </ul>
          <button className="btn btn-ink" type="button" onClick={() => setOpen(true)}>Connect Telegram</button>
          {!hasExchange && <span className="hint">Connect Binance or KuCoin above first; Telegram comes next.</span>}
          {!configured && <span className="hint">Telegram sign-in opens as soon as it is switched on for Copixio.</span>}
        </div>
      ) : (
        <QrLogin onDone={(t) => { setTg(t); setOpen(false); }} onCancel={() => setOpen(false)} />
      )}
    </article>
  );
}

// ---------------------------------------------------------------- 6 Dec (owner): WhatsApp, in place of Discord
// The user's own WhatsApp, linked as a device by QR code (like WhatsApp Web). Copixio only reads the groups chosen.
const WA_GREEN = "#25D366";
function WaLogin({ onDone, onCancel }) {
  const [st, setSt] = useState({ status: "idle" });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  async function start() {
    setBusy(true); setErr(null);
    const j = await api("/api/whatsapp", "POST", { action: "start" });
    setBusy(false);
    if (!j.ok) { setErr(j.error); return; }
    setSt({ status: "linking" });
  }
  useEffect(() => {
    if (st.status !== "linking") return undefined;
    let live = true;
    const t = setInterval(async () => {
      const j = await api("/api/whatsapp");
      if (!live || !j.ok) return;
      if (j.status === "connected") { clearInterval(t); onDone(j.whatsapp); return; }
      if (j.status === "linking") setSt(j); else setSt(j.status === "none" ? { status: "expired" } : j);
    }, 2000);
    return () => { live = false; clearInterval(t); };
  }, [st.status, onDone]);
  async function cancel() { await api("/api/whatsapp", "POST", { action: "cancel" }); onCancel(); }
  return (
    <div className="tile-form">
      <div className="form-col">
        {st.status === "idle" && (
          <>
            <p>Link your WhatsApp by scanning a QR code with the WhatsApp app on your phone, the same way as WhatsApp Web.</p>
            {err && <div className="note bad" role="alert">{err}</div>}
            <div className="actions">
              <button className="btn btn-ink" type="button" disabled={busy} onClick={start}>{busy ? "Preparing the code…" : "Show QR code"}</button>
              <button className="btn-text" type="button" onClick={onCancel}>Cancel</button>
            </div>
          </>
        )}
        {st.status === "linking" && (
          <>
            <div className="qr-box">{st.qr ? <img src={st.qr} alt="WhatsApp link QR code" width="220" height="220" /> : <span className="hint">Preparing the code…</span>}</div>
            <p className="hint" role="status">Waiting for you to scan… The code refreshes by itself. Scan it from inside WhatsApp (Linked devices), not with the phone&apos;s camera app.</p>
            <div className="actions"><button className="btn-text" type="button" onClick={cancel}>Cancel</button></div>
          </>
        )}
        {(st.status === "expired" || st.status === "error" || st.status === "logged_out") && (
          <>
            <div className="note warn" role="alert">{st.status === "error" ? st.error || "WhatsApp did not accept the link." : "The QR code expired."}</div>
            <div className="actions"><button className="btn btn-ink" type="button" onClick={start}>Show a new QR code</button><button className="btn-text" type="button" onClick={onCancel}>Cancel</button></div>
          </>
        )}
      </div>
      <aside className="guide">
        <b>How to scan</b>
        <ol>
          <li>Open WhatsApp on your phone.</li>
          <li>Tap <b>Settings</b> (iPhone) or <b>⋮ Menu</b> (Android).</li>
          <li>Tap <b>Linked devices → Link a device</b>.</li>
          <li>Point the camera at this code.</li>
        </ol>
        <p className="hint">Copixio reads only the groups you choose and never sends messages. Remove it any time in WhatsApp → Linked devices.</p>
      </aside>
    </div>
  );
}

function WhatsAppTile({ wa, setWa, hasExchange }) {
  const [open, setOpen] = useState(false);
  const connected = wa.status === "connected";
  async function logout() {
    if (!window.confirm("Disconnect WhatsApp? Your WhatsApp groups stop trading until you connect again.")) return;
    const j = await api("/api/whatsapp", "POST", { action: "logout" });
    if (j.ok) setWa({ status: "none" });
  }
  return (
    <article className="tile tile-wide">
      <header className="tile-h">
        <span className="tile-mark" style={{ background: WA_GREEN }} aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24"><path fill="#fff" d="M12 2.2A9.8 9.8 0 0 0 3.6 17l-1.4 4.8 4.9-1.3A9.8 9.8 0 1 0 12 2.2Zm0 17.9a8.1 8.1 0 0 1-4.1-1.1l-.3-.2-2.9.8.8-2.8-.2-.3A8.1 8.1 0 1 1 12 20.1Zm4.5-6c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.6 6.6 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7a2.8 2.8 0 0 0 1.8-1.3 2.3 2.3 0 0 0 .2-1.3c-.1-.1-.2-.2-.4-.3Z" /></svg>
        </span>
        <div><h3>WhatsApp</h3><p className="hint">Reads the WhatsApp groups you choose</p></div>
        {connected ? <span className="pill ok">Connected</span> : wa.status === "logged_out" ? <span className="pill bad">Link ended</span> : <span className="pill info">Not connected</span>}
      </header>
      {connected ? (
        <>
          <ul className="acct"><li>
            <div className="row-main"><b>{wa.name || "WhatsApp account"}</b><span className="hint">{wa.phone}</span></div>
            <div className="row-side"><button className="btn-text danger" type="button" onClick={logout}>Disconnect</button></div>
          </li></ul>
          <div className="tile-f"><a className="btn btn-ink" href="/app/groups?add=wa">Choose WhatsApp groups</a></div>
        </>
      ) : !open ? (
        <div className="tile-f">
          {wa.status === "logged_out" && <div className="note warn" role="status">Copixio was removed from WhatsApp → Linked devices. Scan again to keep reading your groups.</div>}
          <ul className="trust-list">
            <li>Only the groups you pick are read; private chats never.</li>
            <li>Copixio never sends a message from your WhatsApp.</li>
            <li>Remove it any time, here or in WhatsApp → Linked devices.</li>
          </ul>
          <button className="btn btn-ink" type="button" disabled={!hasExchange} onClick={() => setOpen(true)}>Connect WhatsApp</button>
          {!hasExchange && <span className="hint">Connect Binance or KuCoin above first; WhatsApp comes next.</span>}
        </div>
      ) : (
        <WaLogin onDone={(w) => { setWa(w); setOpen(false); }} onCancel={() => setOpen(false)} />
      )}
    </article>
  );
}

function Mt5Tile({ accounts, onAdd, onUpdate, onRemove, startOpen = false }) {
  const meta = exchangeMeta("mt5");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [token, setToken] = useState(null); // { id, value }: shown once, never stored in the browser
  const [copied, setCopied] = useState(false);
  const [show, setShow] = useState(startOpen);
  const [rowBusy, setRowBusy] = useState(null);

  // the EA reports every second; the tile shows whether it is online
  useEffect(() => {
    if (!accounts.length) return undefined;
    const t = setInterval(async () => {
      const j = await api("/api/exchanges");
      if (j.ok) (j.exchanges || []).filter((x) => x.exchange === "mt5").forEach(onUpdate);
    }, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts.length]);

  async function create() {
    setBusy(true); setErr(null);
    const j = await api("/api/mt5", "POST", {});
    setBusy(false);
    if (!j.ok) return setErr(j.error);
    onAdd(j.exchange); setToken({ id: j.exchange.id, value: j.token }); setShow(false);
  }
  async function renew(id) {
    if (!window.confirm("Make a new token? The old one stops working at once; paste the new one into the EA.")) return;
    setRowBusy(id); setErr(null);
    const j = await api(`/api/mt5/${id}`, "POST");
    setRowBusy(null);
    if (j.ok) { onUpdate(j.exchange); setToken({ id, value: j.token }); } else setErr(j.error);
  }
  async function remove(id) {
    if (!window.confirm("Remove this MetaTrader 5 connection? Groups that trade on it are switched off.")) return;
    setRowBusy(id); setErr(null);
    const j = await api(`/api/exchanges/${id}`, "DELETE");
    setRowBusy(null);
    if (j.ok) onRemove(id); else setErr(j.error);
  }
  async function copy(v) {
    try { await navigator.clipboard.writeText(v); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* the token is selectable */ }
  }

  const online = accounts.some((x) => x.bridge?.online);
  return (
    <article className="tile" id="tile-mt5">
      <header className="tile-h">
        <span className="tile-mark" style={{ background: meta.color, color: "#fff" }} aria-hidden="true">{meta.mark}</span>
        <div><h3>MetaTrader 5</h3><p className="hint">Forex, gold, indices, crypto CFDs · free Copixio EA · demo or live</p></div>
        {online ? <span className="pill ok">EA online</span> : accounts.length ? <span className="pill wait">EA offline</span> : <span className="pill info">Not connected</span>}
      </header>

      {accounts.length > 0 && (
        <ul className="acct">
          {accounts.map((x) => {
            const b = x.bridge || {};
            return (
              <li key={x.id}>
                <div className="row-main">
                  <b>{x.label || "MetaTrader 5"} <span className={`pill ${b.online ? "ok" : "wait"}`}>{b.online ? "Online" : "Offline"}</span>{b.login && <> <span className={`pill ${x.env === "demo" ? "info" : "ok"}`}>{x.env === "demo" ? "Demo" : "Live"}</span></>}</b>
                  <span className="hint">
                    {b.login ? <>Account <span className="num">{b.login}</span> · {b.server}{b.balance != null && <> · balance <span className="num">{usd(b.balance)}</span> {b.currency}</>}</> : "Waiting for the EA to connect for the first time…"}
                    {b.lastSeenAt && !b.online ? ` · last seen ${new Date(b.lastSeenAt).toLocaleString()}` : ""}
                  </span>
                  {token?.id === x.id && (
                    <div className="note ok" role="status" style={{ marginTop: 8 }}>
                      <b>Your private token. It is shown only now:</b>
                      <div className="num" style={{ wordBreak: "break-all", margin: "6px 0", userSelect: "all" }}>{token.value}</div>
                      <button className="btn btn-line" type="button" onClick={() => copy(token.value)}>{copied ? "Copied" : "Copy token"}</button>
                      <span className="hint"> Paste it into the EA&apos;s <b>InpToken</b> input.</span>
                    </div>
                  )}
                </div>
                <div className="row-side">
                  <button className="btn-text" type="button" disabled={rowBusy === x.id} onClick={() => renew(x.id)}>New token</button>
                  <button className="btn-text danger" type="button" disabled={rowBusy === x.id} onClick={() => remove(x.id)}>Remove</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {err && <div className="note bad" role="alert" style={{ margin: "0 22px 12px" }}>{err}</div>}

      <div className="tile-form">
        <div className="form-col">
          <div className="actions">
            <a className="btn btn-line" href="/mt5/Copixio_Bridge.ex5" download>Download the EA (.ex5)</a>
            <a className="btn-text" href="/mt5/Copixio_Bridge.mq5" download>source (.mq5)</a>
          </div>
          {(show || !accounts.length) ? (
            <div className="actions"><button className="btn btn-ink" type="button" disabled={busy} onClick={create}>{busy ? "Making the token…" : accounts.length ? "Add another MetaTrader 5 terminal" : "Connect MetaTrader 5"}</button></div>
          ) : (
            <div className="actions"><button className="btn-text" type="button" onClick={() => setShow(true)}>Add another MetaTrader 5 terminal</button></div>
          )}
          <span className="hint">Free. Your terminal must stay open (a PC or a VPS). Orders and keys never leave your broker: Copixio only sends the order to your own terminal.</span>
        </div>
        <aside className="guide">
          <b>Set up the EA (5 minutes)</b>
          <ol>{meta.guide.map((s) => <li key={s}>{s}</li>)}</ol>
          <div className="ipbox"><span className="hint">Allow this address in MetaTrader 5</span><b className="num">https://copixio.com</b></div>
        </aside>
      </div>
    </article>
  );
}

export default function ConnectionsClient({ initialExchanges, initialTelegram, serverIp, configured, initialWhatsApp = { status: "none" } }) {
  const [list, setList] = useState(initialExchanges);
  const [tg, setTg] = useState(initialTelegram);
  const [wa, setWa] = useState(initialWhatsApp);
  const add = (x) => setList((l) => [...l, x]);
  const upd = (x) => setList((l) => l.map((y) => (y.id === x.id ? x : y)));
  const rem = (id) => setList((l) => l.filter((y) => y.id !== id));
  const [adding, setAdding] = useState(null);
  // tiles: every exchange with an account, plus the one being added
  const shown = EXCHANGES.map((x) => x.id).filter((id) => id === adding || list.some((a) => a.exchange === id));
  useEffect(() => { if (adding) document.getElementById(`tile-${adding}`)?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [adding]);
  return (
    <>
      <h2 className="sec-title">Exchanges</h2>
      {shown.length > 0 && (
        <div className="tiles">
          {shown.map((k) => k === "mt5" ? (
            <Mt5Tile key={k} accounts={list.filter((x) => x.exchange === "mt5")} onAdd={add} onUpdate={upd} onRemove={rem} startOpen={k === adding && !list.some((x) => x.exchange === "mt5")} />
          ) : (
            <ExchangeTile key={k} kind={k} accounts={list.filter((x) => x.exchange === k)} onAdd={add} onUpdate={upd} onRemove={rem} serverIp={serverIp}
              startOpen={k === adding && !list.some((x) => x.exchange === k)} onClose={() => setAdding(null)} />
          ))}
        </div>
      )}
      <section className="ex-pick" aria-labelledby="ex-pick-h">
        <div className="ex-pick-h"><h3 id="ex-pick-h">{list.length ? "Add another exchange" : "Connect an exchange"}</h3><p className="hint">Spot trading. Your funds stay on the exchange; keys that can withdraw are not used.</p></div>
        <div className="ex-grid">
          {EXCHANGES.map((x) => {
            const has = list.some((a) => a.exchange === x.id);
            return (
              <button key={x.id} type="button" className={`ex-chip${adding === x.id ? " on" : ""}`} aria-pressed={adding === x.id} onClick={() => setAdding(x.id)}>
                <span className="tile-mark" style={{ background: x.color, color: x.ink || "#fff" }} aria-hidden="true">{x.mark}</span>
                <span><b>{x.name}</b><small>{has ? "Connected" : x.bridge ? "Free EA bridge" : x.demo ? "Live or demo" : "Live"}</small></span>
              </button>
            );
          })}
        </div>
      </section>
      <h2 className="sec-title">Signals</h2>
      <TelegramTile tg={tg} setTg={setTg} groupsHref="/app/groups?add=1" hasExchange={list.some((x) => x.status === "ok")} configured={configured} />
      <WhatsAppTile wa={wa} setWa={setWa} hasExchange={list.some((x) => x.status === "ok")} />
    </>
  );
}
