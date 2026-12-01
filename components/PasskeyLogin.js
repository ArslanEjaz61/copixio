"use client";
// 1 Dec (Phase 3): "Sign in with a passkey" on the sign-in page (Face ID, fingerprint, Windows Hello, a security key)
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { browserSupportsWebAuthn, startAuthentication } from "@simplewebauthn/browser";

async function post(body) {
  const r = await fetch("/api/auth/passkey", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  return { ok: !!r && r.ok, ...j, error: j.error || (!r ? "Could not reach Copixio. Try again." : undefined) };
}

export default function PasskeyLogin() {
  const router = useRouter();
  const next = useSearchParams()?.get("next") || "";
  const [supported, setSupported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => { setSupported(browserSupportsWebAuthn()); }, []);
  if (!supported) return null;

  async function go() {
    setBusy(true); setErr(null);
    const o = await post({ step: "options" });
    if (!o.ok) { setBusy(false); return setErr(o.error); }
    let response;
    try { response = await startAuthentication({ optionsJSON: o.options }); }
    catch (e) {
      setBusy(false);
      return setErr(e?.name === "NotAllowedError" ? "Sign-in with a passkey was cancelled." : "This device could not use a passkey. Sign in with your email and password.");
    }
    const v = await post({ step: "verify", response });
    if (!v.ok) { setBusy(false); return setErr(v.error); }
    router.replace(/^\/(app|admin)(\/[\w\-/]*)?$/.test(next) ? next : "/app");
    router.refresh();
  }

  return (
    <div className="au-pk">
      <div className="au-or"><span>or</span></div>
      <button className="btn btn-line btn-block" type="button" onClick={go} disabled={busy}>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="9" r="4" /><path d="M2 21v-1a6 6 0 0 1 9-5.2" /><circle cx="17.5" cy="13.5" r="2.5" /><path d="M17.5 16v5l1.5-1.2" /></svg>
        {busy ? "Waiting for your passkey…" : "Sign in with a passkey"}
      </button>
      {err && <div className="note bad" role="alert">{err}</div>}
    </div>
  );
}
