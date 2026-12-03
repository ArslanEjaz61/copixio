// 3 Dec: the version of the Terms of Use + Risk Disclaimer. Change it when /terms or /risk-disclaimer change in substance:
// every user is then asked to accept again (app/app/layout.js) and the new acceptance is stored in Consent.
export const TERMS_VERSION = "2026-12-03";

// the sentences the user ticks, stored word for word with each acceptance (Consent.statement)
export const SIGNUP_STATEMENT = "I have read and agree to the Terms of Use and the Risk Disclaimer. I understand that trading is risky, that the bot can make mistakes, and that I am responsible for my own trades.";
export const GATE_STATEMENT = "I have read and agree to the Terms of Use and the Risk Disclaimer.";
export const slipStatement = (pct) => `I understand how slippage protection works for this group (maximum distance from the entry: ${pct}%).`;

// request details kept with a consent record
export async function consentMeta(req) {
  const { clientMeta } = await import("@/lib/auth");
  const { ip, ua } = await clientMeta();
  return { ip, ua, lang: (req?.headers?.get("accept-language") || "").slice(0, 100) };
}
