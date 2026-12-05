import { TERMS_VERSION } from "@/lib/terms";

export const metadata = { title: "Risk Disclaimer" };

// 3 Dec: accepted together with the Terms of Use
export default function RiskDisclaimer() {
  return (
    <>
      <h1>Risk Disclaimer</h1>
      <p className="hint">Version {TERMS_VERSION}. Please read this before you connect an exchange or switch a signal group on.</p>
      <p><b>You can lose money, including all of it.</b> Crypto, futures, forex and CFD prices can move very fast. Leverage makes both gains and losses larger, and a leveraged position can be liquidated.</p>
      <p><b>Signals are not advice.</b> Signals come from groups and people that Copixio does not control or check. A signal can be wrong, late, changed or deleted after you traded it.</p>
      <p><b>The bot can make mistakes.</b> Copixio can misread a signal, miss it, act on it late or twice, fill at a worse price, or stop working during an outage of our servers, your exchange, Telegram, WhatsApp or the internet. A stop loss or a target is not guaranteed to be filled at its price.</p>
      <p><b>Safety features have limits.</b> Slippage protection, loss limits and the kill switch reduce risk but cannot remove it, and they can act late in a fast market.</p>
      <p><b>You stay in control and responsible.</b> Watch your account, start with small sizes or a demo account, use API keys without withdrawal rights, and only trade money you can afford to lose. Results shown in Copixio are past results and do not predict future results.</p>
      <p>Full terms: <a href="/terms">Terms of Use</a>.</p>
    </>
  );
}
