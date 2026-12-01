"use client";
// 1 Dec (Phase 3): Settings -> Passkeys. Add one on this device (Face ID, fingerprint, Windows Hello, phone, security
// key), see the list, remove one.
import { useEffect, useState } from "react";
import { browserSupportsWebAuthn, startRegistration } from "@simplewebauthn/browser";

async function api(path, method = "GET", body) {
  const r = await fetch(path, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  return { ok: !!r && r.ok, ...j, error: j.error || (!r ? "Could not reach Copixio. Try again." : undefined) };
}
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "never");

function guessName() {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const os = /iPhone|iPad/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android phone" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows PC" : /Linux/.test(ua) ? "Linux PC" : "This device";
  const br = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : /Firefox\//.test(ua) ? "Firefox" : "";
  return br ? `${os} · ${br}` : os;
}

export default function PasskeysCard() {
  const [list, setList] = useState(null);
  const [supported, setSupported] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    setSupported(browserSupportsWebAuthn());
    api("/api/passkeys").then((j) => setList(j.ok ? j.passkeys : []));
  }, []);

  async function add() {
    setBusy(true); setMsg(null);
    const o = await api("/api/passkeys", "POST", { step: "options" });
    if (!o.ok) { setBusy(false); return setMsg({ bad: true, text: o.error }); }
    let response;
    try { response = await startRegistration({ optionsJSON: o.options }); }
    catch (e) {
      setBusy(false);
      return setMsg({ bad: true, text: e?.name === "InvalidStateError" ? "This device already has a Copixio passkey." : e?.name === "NotAllowedError" ? "Adding the passkey was cancelled." : "This device could not make a passkey." });
    }
    const v = await api("/api/passkeys", "POST", { step: "verify", response, name: guessName() });
    setBusy(false);
    if (!v.ok) return setMsg({ bad: true, text: v.error });
    setList((l) => [...(l || []), v.passkey]);
    setMsg({ bad: false, text: "Passkey added. Next time, press “Sign in with a passkey” on the sign-in page." });
  }
  async function remove(k) {
    if (!window.confirm(`Remove the passkey “${k.name}”? You can still sign in with your email and password.`)) return;
    const j = await api(`/api/passkeys?id=${k.id}`, "DELETE");
    if (j.ok) setList((l) => l.filter((x) => x.id !== k.id)); else setMsg({ bad: true, text: j.error });
  }

  return (
    <section className="panel" style={{ marginTop: 20 }}>
      <div className="panel-h"><h2>Passkeys</h2><span className="hint">Sign in with Face ID, a fingerprint, Windows Hello or a security key: no password to type or steal.</span></div>
      <div className="pk-b">
        {list === null ? <p className="hint">Loading…</p> : list.length === 0 ? <p className="hint">No passkey yet.</p> : (
          <ul className="acct">{list.map((k) => (
            <li key={k.id}>
              <div className="row-main"><b>{k.name}</b><span className="hint">Added {day(k.createdAt)} · last used {day(k.lastUsedAt)}{k.synced ? " · synced to your other devices" : ""}</span></div>
              <div className="row-side"><button className="btn-text danger" type="button" onClick={() => remove(k)}>Remove</button></div>
            </li>
          ))}</ul>
        )}
        {supported ? <button className="btn btn-ink" type="button" onClick={add} disabled={busy}>{busy ? "Follow your device…" : "Add a passkey"}</button>
          : <p className="hint">This browser cannot make passkeys. Use a recent Chrome, Safari, Edge or Firefox.</p>}
        {msg && <div className={`note ${msg.bad ? "bad" : "ok"}`} role="status">{msg.text}</div>}
      </div>
    </section>
  );
}
