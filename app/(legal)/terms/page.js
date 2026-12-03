import { TERMS_VERSION } from "@/lib/terms";

export const metadata = { title: "Terms of Use" };

// 3 Dec: the full terms every user accepts at sign-up (and again when TERMS_VERSION changes)
export default function Terms() {
  return (
    <>
      <h1>Terms of Use</h1>
      <p className="hint">Version {TERMS_VERSION}. By creating an account or using Copixio you agree to these terms and to the <a href="/risk-disclaimer">Risk Disclaimer</a>. If you do not agree, do not use Copixio.</p>

      <h2>1. What Copixio is</h2>
      <p>Copixio is software. It reads trading signals from the Telegram groups, Discord channels and other sources you choose, and places orders on your own exchange or broker account through the API key or connection you provide, following the rules you set. Copixio does not hold your funds, does not trade on its own judgement and does not manage money for you.</p>

      <h2>2. No financial advice</h2>
      <p>Nothing in Copixio, on this website, in our messages or in any signal is financial, investment, legal or tax advice. Signals come from third parties that Copixio does not control or check. You decide which signals to follow and how much to risk.</p>

      <h2>3. Trading risk</h2>
      <p>Trading crypto, futures, forex and CFDs carries a high risk of loss, including the loss of all the money in your account. Leverage increases that risk. Past results, including results shown in Copixio, do not guarantee future results. Only trade money you can afford to lose.</p>

      <h2>4. The bot can make mistakes</h2>
      <p>Copixio is automated software and it can go wrong. Among other things, it can:</p>
      <ul>
        <li>read a signal wrongly (a wrong coin, side, entry, stop loss or target), or read a message as a signal when it is not one;</li>
        <li>miss a signal, or act on it late, twice, or at a worse price than the signal;</li>
        <li>open, size or close a position differently from what you expected;</li>
        <li>stop working because of an outage of our servers, your exchange, Telegram, Discord, MetaTrader, the internet or any other service.</li>
      </ul>
      <p>Copixio does not guarantee that any order is placed, filled, closed or protected by a stop loss. You must watch your account and your open positions yourself, and you can close them at any time on your exchange or with the kill switch.</p>

      <h2>5. Safety features</h2>
      <p>Slippage protection, loss limits, the kill switch and similar features are there to reduce risk. They can fail or act later than expected, for example in fast markets or during an outage, and they do not guarantee that a loss stays within any limit.</p>

      <h2>6. Your responsibilities</h2>
      <ul>
        <li>You are at least 18 years old and allowed to trade in your country.</li>
        <li>You choose the signal sources, the settings and the account each group trades on, and you check them before switching a group on.</li>
        <li>You create API keys with trading rights only, never with withdrawal rights, and you keep your own account secure.</li>
        <li>You keep your Telegram, Discord and exchange accounts within those services&apos; own rules.</li>
        <li>You are responsible for every order placed on your account through Copixio, and for any taxes on your trading.</li>
      </ul>

      <h2>7. Third-party services</h2>
      <p>Exchanges, brokers, Telegram, Discord, MetaTrader and signal providers are run by other companies. Copixio is not responsible for what they do, for their outages or rule changes, for losses on their side, or for the content of any signal.</p>

      <h2>8. Plans and payments</h2>
      <p>A plan gives access to the software for the period paid. A free trial can end at any time. Crypto payments cannot be reversed; if you think you were charged in error, contact us at <a href="mailto:support@copixio.com">support@copixio.com</a>.</p>

      <h2>9. Availability and changes</h2>
      <p>We work to keep Copixio running but do not promise that it is always available or free of errors. We may change, pause or stop features, for example to fix a problem or follow an exchange&apos;s rules.</p>

      <h2>10. Limitation of liability</h2>
      <p>To the fullest extent the law allows, Copixio and the people behind it are not liable for trading losses, missed profits, losses caused by errors or delays of the software or of any third-party service, or any indirect or consequential loss. If we are found liable for anything, our total liability is limited to the fees you paid to Copixio in the three months before the event.</p>

      <h2>11. Indemnity</h2>
      <p>You agree to cover Copixio for any claim, loss or cost that results from your use of Copixio, your trading, the signals you follow, or your breach of these terms or of any law.</p>

      <h2>12. Suspension and closing an account</h2>
      <p>We may suspend or close an account that breaks these terms, misuses the service or puts other users at risk. You can stop using Copixio and ask us to close your account at any time.</p>

      <h2>13. Changes to these terms</h2>
      <p>We may update these terms. When the change matters, Copixio asks you to read and accept the new version before you continue. The version you accepted, with the date and time, is kept with your account.</p>

      <h2>14. Contact</h2>
      <p><a href="mailto:support@copixio.com">support@copixio.com</a></p>
    </>
  );
}
