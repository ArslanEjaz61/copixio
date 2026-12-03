"use client";
// 3 Dec (owner): a signed-in user who has not accepted the current Terms of Use + Risk Disclaimer sees only this until
// they accept. Existing accounts accept once; new accounts already accepted at sign-up.
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function TermsGate({ version }) {
  const router = useRouter();
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  async function accept() {
    if (!agree) return setErr("Tick the box to continue.");
    setBusy(true); setErr(null);
    const r = await fetch("/api/terms", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agree: true, version }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok) { setErr(j.error || "Could not reach Copixio. Try again."); setBusy(false); return; }
    router.refresh();
  }

  return (
    <div className="cx-gate" role="dialog" aria-modal="true" aria-labelledby="cx-gate-h">
      <div className="cx-gate-card">
        <h1 id="cx-gate-h">Before you continue</h1>
        <p>Please read and accept our Terms of Use and Risk Disclaimer. In short:</p>
        <ul>
          <li><b>Trading is risky.</b> You can lose money, including all of it. Leverage makes losses larger.</li>
          <li><b>Signals are not advice.</b> They come from third parties Copixio does not control.</li>
          <li><b>The bot can make mistakes.</b> It can misread, miss, delay or repeat a signal, fill at a worse price, or stop during an outage. Stops and targets are not guaranteed.</li>
          <li><b>You stay responsible</b> for your settings, your keys (no withdrawal rights) and every trade on your account. Watch your positions yourself.</li>
          <li>Copixio is not liable for trading losses (see the limitation of liability in the Terms).</li>
        </ul>
        <p className="hint">Read the full texts: <a href="/terms" target="_blank" rel="noopener">Terms of Use</a> · <a href="/risk-disclaimer" target="_blank" rel="noopener">Risk Disclaimer</a> · <a href="/privacy" target="_blank" rel="noopener">Privacy</a></p>
        <label className="check cx-gate-agree">
          <input type="checkbox" checked={agree} onChange={(e) => { setAgree(e.target.checked); setErr(null); }} />
          <span>I have read and agree to the Terms of Use and the Risk Disclaimer.</span>
        </label>
        {err && <div className="note bad" role="alert">{err}</div>}
        <div className="cx-gate-actions">
          <button className="btn btn-ink" type="button" disabled={busy || !agree} onClick={accept}>{busy ? "Saving…" : "I agree, continue"}</button>
        </div>
        <p className="hint">Version {version}. Your acceptance is saved with the date and time.</p>
      </div>
    </div>
  );
}
