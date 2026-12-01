// node scripts/test-parser.mjs  -> prints PASS/FAIL per sample; exits 1 on any failure.
import { parseSignal } from "../lib/parser.js";

const cases = [
  ["#ARIA/USDT LONG\nEntry 0.2495\nTP1 0.2580 · TP2 0.2620\nSL 0.2410", { base: "ARIA", side: "long", entryLow: 0.2495, targets: [0.258, 0.262], stop: 0.241 }],
  ["🟢 BTCUSDT\nBuy zone: 64000 - 64500\nTargets: 65500 - 66500 - 68000\nStop loss: 62900", { base: "BTC", side: "long", entryLow: 64000, entryHigh: 64500, targets: [65500, 66500, 68000], stop: 62900 }],
  ["Coin: $PEPE\nLONG\nEntry: 0.00001234\nTarget 1: 0.00001300\nTarget 2: 0.00001400\nStop: 0.00001150\nLeverage 10x", { base: "PEPE", side: "long", targets: [0.000013, 0.000014], stop: 0.0000115 }],
  ["SOL/USDT SHORT\nEntry 150\nTP 140\nSL 156", { base: "SOL", side: "short" }],
  ["#LINK\nBuy CMP\nTargets:\n1) 15.2\n2) 15.8\n3) 16.5\nSL 13.9", { base: "LINK", side: "long", market: true, targets: [15.2, 15.8, 16.5], stop: 13.9 }],
  ["Good morning traders! Market looks bullish today, stay safe.", { ok: false }],
  ["ETH/USDT long entry 3000 SL 3100", { ok: false }],
  ["#DOGEUSDT 🟢\nEntry: 0.1520-0.1500\nTP1: 0.1580\nTP2: 0.1650\nSL: 0.1450", { base: "DOGE", side: "long", entryLow: 0.15, entryHigh: 0.152, targets: [0.158, 0.165], stop: 0.145 }],
  ["🟢 SOL/USDT TP1 150 ✅ hit", { ok: false }],
  ["Bullish on ETH/USDT, target 4000", { ok: false }],
  ["Don't buy BTC/USDT now, wait for 60000", { ok: false }],
  ["#BNB/USDT LONG\nEntry: market\nSL 5%\nTP 700", { base: "BNB", side: "long", stop: null, targets: [700] }],
  ["ADA/USDT long\nEntry 0.45\nTarget 0.50\nStop 3x", { base: "ADA", stop: null }],
  // 25 Nov: Tradex posts (bare coin first, $ before prices)
  ["PIEVERSE Market entry: $3.64 Stop-loss: $3 Target: $5.3", { base: "PIEVERSE", side: "long", entryLow: 3.64, targets: [5.3], stop: 3 }],
  ["BTC Entry: 57850 SL: 55081 TP: 64800", { base: "BTC", side: "long", entryLow: 57850, targets: [64800], stop: 55081 }],
  ["ETH Entry: 3000 SL: 3100 TP: 2800", { base: "ETH", side: "short", stop: 3100, targets: [2800] }],
  ["GM fam, entry soon, stop by later for targets", { ok: false }],
  ["Hello Entry: 5 SL: 4 TP: 6", { ok: false }],
  // 1 Dec: @Bitcoinhabebe's real post (30 Nov): "I will update" is not an update, "4H close below X" stops at X
  ["$Q LONG \n                                    \nEntry : From now/current price till 0.02250 ( DCA )\n\nTarget : I will update\n\nSL : 4H close below 0.02150\n\nNote : Dont use high leverage  and dont never go all in on a single call", { base: "Q", side: "long", market: true, entryHigh: 0.0225, stop: 0.0215, targets: [] }],
  ["$ABC LONG\nEntry: 1.20\nSL: daily close below 1.10\nTP: 1.50", { base: "ABC", side: "long", stop: 1.1, targets: [1.5] }],
  ["$ABC LONG\nEntry: 1.20\nSL 1.10\nTP 1.50\nUpdate: TP1 hit", { ok: false }],
  ["$GTAI Is exploding close to 2x with an insane uptrend 🔥", { ok: false }],
  ["DOGE/USDT buy entry 0.15 tp 0.16 sl 0.14", { base: "DOGE", targets: [0.16], stop: 0.14 }],
  ["#XRP LONG\nEntry 0.5\nTP1. 0.55\nTP2. 0.6\nSL 0.45", { base: "XRP", targets: [0.55, 0.6] }],
  ["#XRP LONG\nEntry 0.5\nTP1 0.55 TP2 0.6\nSL 0.45", { base: "XRP", targets: [0.55, 0.6] }],
  // 1 Dec (Phase 3): stop / breakout entries; "stop" in them is not the stop loss
  ["#SOL/USDT Buy stop 150\nTP 160\nSL 144", { base: "SOL", side: "long", entryLow: 150, stop: 144, targets: [160], entryType: "stop" }],
  ["$ARB long above 1.20\nTarget 1.40\nStop loss 1.10", { base: "ARB", side: "long", entryLow: 1.2, stop: 1.1, targets: [1.4], entryType: "stop" }],
  ["#LINK LONG\nEntry on break above 15.5\nTP1 16.5\nSL 14.8", { base: "LINK", side: "long", entryLow: 15.5, stop: 14.8, entryType: "stop" }],
  ["#XRP LONG\nEntry 0.5\nSL 0.45\nTP 0.6", { base: "XRP", entryType: undefined }],
  // review 1 Dec: a stop LOSS on the line after the side word is never an entry
  ["BTCUSDT\nLong\nStop: 59000\nEntry: 60000\nTP1: 61000", { base: "BTC", side: "long", entryLow: 60000, stop: 59000, entryType: undefined }],
  ["#ETH Short\nStop loss 3400\nEntry 3300\nTP 3200", { base: "ETH", side: "short", entryLow: 3300, stop: 3400, entryType: undefined }],
  ["#BTC Long\nEntry 60000\nSL: break below 59000\nTP 62000", { base: "BTC", entryLow: 60000, stop: 59000, entryType: undefined }],
  ["#ETH LONG stop loss 2900\nEntry 3000\nTP 3200", { base: "ETH", entryLow: 3000, stop: 2900, entryType: undefined }],
  // 25 Nov: forex / gold / index signals (MetaTrader 5)
  ["XAUUSD BUY NOW\nSL 2340\nTP1 2360\nTP2 2370", { base: "XAUUSD", side: "long", market: true, stop: 2340, targets: [2360, 2370], fx: true }],
  ["GBPJPY SELL 191.50 SL 192.10 TP 190.20", { base: "GBPJPY", side: "short", entryLow: 191.5, stop: 192.1, targets: [190.2], fx: true }],
  ["EUR/USD Buy @ 1.0850\nSL 1.0820\nTP1 1.0910", { base: "EURUSD", side: "long", entryLow: 1.085, stop: 1.082, targets: [1.091], fx: true }],
  ["🔥 XAUUSD Buy 2,350.50 SL 2,340 TP 2,360", { base: "XAUUSD", side: "long", entryLow: 2350.5, stop: 2340, targets: [2360], fx: true }],
  ["US30 SELL 38000 SL 38100 TP 37800", { base: "US30", side: "short", entryLow: 38000, stop: 38100, targets: [37800], fx: true }],
  ["XAUUSD SELL\nSL 2360\nTP 2340", { base: "XAUUSD", side: "short", market: true, stop: 2360, targets: [2340], fx: true }],
  ["AUDUSD Sell Limit 0.6600 SL 0.6650 TP 0.6500", { base: "AUDUSD", side: "short", entryLow: 0.66, stop: 0.665, fx: true }],
  ["BTC/USDT long entry 60000 SL 59000 TP 62000", { base: "BTC", side: "long", entryLow: 60000, stop: 59000 }],
  ["Gold is bullish today, EUR and USD both moving", { ok: false }],
];

let fail = 0;
for (const [text, want] of cases) {
  const got = parseSignal(text);
  const bad = [];
  for (const [k, v] of Object.entries(want)) {
    const g = k === "ok" ? got.ok : got[k];
    if (JSON.stringify(g) !== JSON.stringify(v)) bad.push(`${k}: want ${JSON.stringify(v)} got ${JSON.stringify(g)}`);
  }
  if (want.ok !== false && !got.ok) bad.push(`not parsed: ${got.reason}`);
  if (bad.length) { fail++; console.log("FAIL", JSON.stringify(text.slice(0, 40)), "\n   ", bad.join("\n    ")); }
  else console.log("PASS", JSON.stringify(text.slice(0, 40)));
}
console.log(fail ? `${fail} FAILED` : "ALL PASS");
process.exit(fail ? 1 : 0);
