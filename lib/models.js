// Data model shared by the web app and the workers (plain Node): keep this file free of Next-only imports.
import mongoose from "mongoose";
import { EXCHANGE_IDS } from "./exchanges/list.js";

const { Schema, models, model } = mongoose;
const Id = Schema.Types.ObjectId;

const UserSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, trim: true, maxlength: 80 },
    passwordHash: { type: String, required: true },
    emailVerifiedAt: { type: Date, default: null },
    role: { type: String, enum: ["user", "admin"], default: "user" },
    plan: { type: String, enum: ["none", "starter", "pro", "desk"], default: "none" },
    planUntil: { type: Date, default: null },
    trial: { type: Boolean, default: false }, // the free trial given at sign-up; a confirmed payment ends it
    wantedPlan: { type: String, default: null },
    botPaused: { type: Boolean, default: false }, // the one switch that stops every new trade
    notifyChatId: { type: String, default: null }, // Telegram chat of the Copixio notification bot
    notifyLinkHash: { type: String, default: null, index: true }, // SHA-256 of the one-time /start code
    notifyLinkExpires: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    geminiKeySealed: { type: String, default: null }, // optional own Gemini key for chart pictures (lib/vision.js)
    geminiKeyTail: { type: String, default: null },
    favCoins: { type: [String], default: [] }, // 27 Nov: favourite coins (base tickers)
    favOnly: { type: Boolean, default: false }, // trade only the favourites (off: every signal trades, as before)
    // 1 Dec (Phase 3): account-wide loss limits in USDT, realised P&L of closed trades; 0 = no limit. When one is
    // reached no new trade opens until the day / week (Monday) / month (the 1st) ends, in UTC.
    riskDayUsdt: { type: Number, default: 0, min: 0 },
    riskWeekUsdt: { type: Number, default: 0, min: 0 },
    riskMonthUsdt: { type: Number, default: 0, min: 0 },
    killedAt: { type: Date, default: null }, // the last time the kill switch closed everything
    // 3 Dec: the Terms of Use / Risk Disclaimer this account accepted (lib/terms.js TERMS_VERSION); each acceptance is
    // also kept in Consent with its time, IP and browser
    termsVersion: { type: String, default: null },
    termsAcceptedAt: { type: Date, default: null },
    tourDoneAt: { type: Date, default: null }, // 3 Dec: the welcome tour was finished or skipped
    // 3 Dec: referrals (lib/referral.js). refCode = this user's own link code; referredBy = who invited them;
    // refRewardedAt / refRewardDays = when this (invited) user earned their inviter free days, and how many
    refCode: { type: String, default: undefined, index: { unique: true, sparse: true } },
    referredBy: { type: Id, ref: "User", default: null, index: true },
    refRewardedAt: { type: Date, default: null },
    refRewardDays: { type: Number, default: 0 },
    // 6 Dec (owner/Raid): the affiliate whose link (copixio.com/@handle) this user signed up with (lib/affiliate.js)
    affiliateId: { type: Id, ref: "Affiliate", default: null, index: true },
  },
  { timestamps: true }
);

// A login session. The cookie carries a random token; only its SHA-256 is stored, so a database leak cannot be replayed.
const SessionSchema = new Schema(
  {
    userId: { type: Id, ref: "User", required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    ip: String,
    ua: String,
  },
  { timestamps: true }
);
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// One-time tokens: email verification and password reset. Hashed like sessions.
const TokenSchema = new Schema(
  {
    userId: { type: Id, ref: "User", required: true, index: true },
    kind: { type: String, enum: ["verify", "reset", "code"], required: true }, // code: the 6-digit sign-up code (24 Nov)
    attempts: { type: Number, default: 0 }, // wrong code entries (a code dies after 5)
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true }
);
TokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// An exchange API key. Secrets are sealed (AES-256-GCM, lib/seal.js) and never sent back to the browser.
const ExchangeSchema = new Schema(
  {
    userId: { type: Id, ref: "User", required: true, index: true },
    exchange: { type: String, enum: EXCHANGE_IDS, required: true },
    env: { type: String, enum: ["live", "demo"], required: true },
    label: { type: String, trim: true, maxlength: 40 },
    keyTail: String,
    keySealed: { type: String, required: function () { return this.exchange !== "mt5"; } },
    secretSealed: { type: String, required: function () { return this.exchange !== "mt5"; } },
    passphraseSealed: String,
    // 25 Nov: MetaTrader 5 bridge. The EA proves itself with a private token (only its SHA-256 is stored) and reports the account.
    bridge: {
      tokenHash: { type: String, index: true, sparse: true },
      lastSeenAt: Date, login: String, server: String, currency: String, accountName: String,
      balance: Number, equity: Number, leverage: Number, build: Number,
    },
    status: { type: String, enum: ["ok", "error"], default: "ok" },
    lastError: { type: String, default: null },
    usdtFree: { type: Number, default: 0 },
    ipRestricted: { type: Boolean, default: null },
    checkedAt: Date,
  },
  { timestamps: true }
);

// A user's Telegram login (MTProto). The session string is sealed; the pending fields live only during sign-in.
const TelegramSchema = new Schema(
  {
    userId: { type: Id, ref: "User", required: true, unique: true },
    phone: String,
    sessionSealed: String,
    pendingSessionSealed: String,
    phoneCodeHash: String,
    pendingAt: Date,
    codeVia: String, // 23 Nov: where Telegram sent the login code (app / sms / call / email ...)
    codeNextVia: String, // the other way it can send it ("Send by SMS instead")
    tgUserId: String,
    tgName: String,
    status: { type: String, enum: ["pending", "connected", "error", "logged_out"], default: "pending" },
    lastError: { type: String, default: null },
    connectedAt: Date,
  },
  { timestamps: true }
);

// 6 Dec: the user's WhatsApp, linked as a device by scanning a QR code (like WhatsApp Web). The login keys live on the
// server in data/wa/<userId> (outside git); this keeps who is linked and the state for the page.
const WhatsAppSchema = new Schema(
  {
    userId: { type: Id, ref: "User", required: true, unique: true },
    phone: { type: String, default: null },
    name: { type: String, default: null },
    status: { type: String, enum: ["linking", "connected", "logged_out", "error"], default: "linking" },
    lastError: { type: String, default: null },
    connectedAt: Date,
  },
  { timestamps: true }
);

// A Telegram group/channel the user follows, with the money rules for its signals.
const GroupSchema = new Schema(
  {
    userId: { type: Id, ref: "User", required: true, index: true },
    chatId: { type: String, required: true },
    title: { type: String, maxlength: 200 },
    kind: { type: String, enum: ["group", "channel", "user"], default: "group" },
    enabled: { type: Boolean, default: false },
    exchangeId: { type: Id, ref: "Exchange", default: null },
    sizeMode: { type: String, enum: ["fixed", "percent"], default: "fixed" },
    sizeUsdt: { type: Number, default: 20 },
    sizePercent: { type: Number, default: 5 },
    maxOpen: { type: Number, default: 3 },
    slMode: { type: String, enum: ["signal", "percent"], default: "signal" },
    slPercent: { type: Number, default: 3 }, // used when slMode=percent and as the fallback when a signal has no SL
    tpMode: { type: String, enum: ["signal", "percent"], default: "signal" },
    tpPercent: { type: Number, default: 4 },
    tpSplit: { type: String, enum: ["first", "even", "half"], default: "even" }, // how the position is sold over the targets
    moveSlToEntry: { type: Boolean, default: true }, // after the first target, the stop moves to the entry price
    dailyLossUsdt: { type: Number, default: 0 }, // 0 = no limit
    maxEntryGapPct: { type: Number, default: 1 }, // skip when the market is this far above the signal entry (3 Dec: default 1, was 2)
    slipAckAt: { type: Date, default: null }, // 3 Dec: the user read the slippage protection note before switching this group on
    slipAckPct: { type: Number, default: null }, // ...for this limit; a different limit asks again
    // 1 Dec (Phase 3): instead of skipping, wait this many hours for the entry: a limit entry (price comes down to it),
    // a stop / breakout entry (price goes up through it) or the price coming back within maxEntryGapPct. 0 = skip.
    entryWaitHours: { type: Number, default: 24, min: 0, max: 168 },
    weeklyLossUsdt: { type: Number, default: 0 }, // 0 = no limit (dailyLossUsdt above is the day's)
    monthlyLossUsdt: { type: Number, default: 0 },
    // who may post a signal: everyone, the group's admins (a channel's own posts count as admin), or chosen people
    senderMode: { type: String, enum: ["all", "admins", "selected"], default: "all" },
    senders: { type: [String], default: [] }, // Telegram user ids / WhatsApp participant ids
    // 24 Nov: where the signals are traded. spot = longs only; futures = long and short; both = a long is bought on
    // spot AND opened on futures, a short goes to futures
    market: { type: String, enum: ["spot", "futures", "both"], default: "spot" },
    leverage: { type: Number, default: 5, min: 1, max: 20 }, // futures, isolated margin
    // 1 Dec: a spot group whose coin is not on spot (only on futures): open the long on futures at `leverage`, or skip
    notOnSpot: { type: String, enum: ["futures", "skip"], default: "futures" },
    // 25 Nov: MetaTrader 5 groups: a fixed lot size, or the money to risk per trade (the EA sizes the lots from the stop distance)
    lots: { type: Number, default: 0.01, min: 0.01, max: 100 },
    riskUsd: { type: Number, default: 0, min: 0, max: 100000 },
    // 24 Nov: the Telegram account this group was added with. Another account connected = the group is hidden and off.
    tgUserId: { type: String, default: null },
    // 1 Dec: the hidden "Manual entry" group (chatId "manual") behind the Manual trade page. It is never read from
    // Telegram: it stays enabled:false, so the listener and the plan's group cap ignore it; the trader still trades it.
    manual: { type: Boolean, default: false },
    // 1 Dec: where the signals come from. A Discord group is a channel in the user's own server (chatId "dc:<channel id>")
    // that receives the community's announcement channel through Discord's Follow; workers/discord.mjs reads it.
    // 6 Dec (owner): Discord removed from the app (old "discord" groups stay in the database, hidden and off);
    // WhatsApp added: a group of the user's own linked WhatsApp (chatId "wa:<group jid>"), read by workers/whatsapp.mjs.
    source: { type: String, enum: ["telegram", "discord", "whatsapp"], default: "telegram" },
    waPhone: { type: String, default: null }, // the WhatsApp number this group was added with
    guildId: { type: String, default: null },
  },
  { timestamps: true }
);
GroupSchema.index({ userId: 1, chatId: 1 }, { unique: true });

// Every message the reader saw in an enabled group, with what the parser found and what happened.
const SignalSchema = new Schema(
  {
    userId: { type: Id, ref: "User", required: true, index: true },
    groupId: { type: Id, ref: "Group", required: true },
    chatId: String,
    messageId: String,
    text: { type: String, maxlength: 4000 },
    parsed: Schema.Types.Mixed,
    outcome: { type: String, enum: ["traded", "skipped", "not_a_signal", "error", "queued", "processing", "waiting"], default: "queued" },
    reason: String,
    tradeId: { type: Id, ref: "Trade", default: null },
    // 1 Dec (Phase 3): who posted it (Telegram user / Discord author; null = the channel itself), for "admins only" /
    // "selected people"; and a signal WAITING for its entry: { kind: "limit" | "stop" | "back", level, leg }
    senderId: { type: String, default: null },
    senderName: { type: String, default: null },
    wait: { type: Schema.Types.Mixed, default: undefined },
    waitUntil: { type: Date, default: null },
    entryOk: { type: Boolean, default: false }, // the wait was met: the trader enters without the entry checks
  },
  { timestamps: true }
);
SignalSchema.index({ userId: 1, chatId: 1, messageId: 1 }, { unique: true });
SignalSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 864e5 / 1000 });
SignalSchema.index({ outcome: 1, waitUntil: 1 }, { partialFilterExpression: { outcome: "waiting" } });

// A position the bot opened. Sells (targets, stop, manual) are appended to `fills`.
const TradeSchema = new Schema(
  {
    userId: { type: Id, ref: "User", required: true, index: true },
    groupId: { type: Id, ref: "Group" },
    signalId: { type: Id, ref: "Signal" },
    exchangeId: { type: Id, ref: "Exchange", required: true },
    exchange: String,
    env: String,
    symbol: String, // exchange format: ARIAUSDT (Binance) / ARIA-USDT (KuCoin)
    base: String,
    side: { type: String, default: "long" },
    market: { type: String, enum: ["spot", "futures", "cfd"], default: "spot" }, // 24 Nov; cfd = MetaTrader 5
    mt5: { type: Schema.Types.Mixed, default: undefined }, // { positionId, ticket, symbol (broker name), lastSeenAt }
    leverage: Number, // futures
    marginUsdt: Number, // futures: the user's own money in the position (costUsdt is the notional)
    contractSize: Number, // futures: qty is in contracts
    status: { type: String, enum: ["opening", "open", "closing", "closed", "failed"], default: "opening", index: true },
    clientOrderId: { type: String, unique: true, sparse: true },
    entryPrice: Number,
    qty: Number, // bought
    qtyLeft: Number, // still held
    costUsdt: Number,
    stopPrice: Number,
    targets: [{ price: Number, share: Number, done: { type: Boolean, default: false } }],
    stopOrderId: String,
    fills: [{ kind: String, price: Number, qty: Number, usdt: Number, fee: Number, at: Date, orderId: String }],
    exitPrice: Number,
    pnlUsdt: { type: Number, default: 0 },
    feesUsdt: { type: Number, default: 0 },
    outcome: String, // TP, SL, BE, MANUAL, ...
    closeRequested: { type: Boolean, default: false },
    error: String,
    openedAt: Date,
    closedAt: Date,
  },
  { timestamps: true }
);

// A payment for a plan (USDT, or a Binance referral sign-up). Approved by an admin (or by the on-chain check when a wallet is configured).
const PaymentSchema = new Schema(
  {
    userId: { type: Id, ref: "User", required: true, index: true },
    plan: { type: String, enum: ["starter", "pro", "desk"], required: true },
    months: { type: Number, default: 1 },
    amountUsdt: Number,
    network: { type: String, default: "TRC20" },
    txid: { type: String, trim: true, maxlength: 120, unique: true, sparse: true },
    // 6 Dec (owner): how the plan is paid. "referral" = the user opened a Binance account with Copixio's referral link;
    // an admin checks the UID in Binance's referral list before approving. stripe is shown, not live yet.
    method: { type: String, enum: ["usdt", "referral", "stripe"], default: "usdt" },
    binanceUid: { type: String, trim: true, maxlength: 20 },
    uidVerified: { type: Boolean, default: false }, // the UID came from the user's own connected Binance key
    status: { type: String, enum: ["submitted", "approved", "rejected"], default: "submitted" },
    note: String,
    decidedAt: Date,
    decidedBy: { type: Id, ref: "User" },
  },
  { timestamps: true }
);

// 6 Dec (owner/Raid): affiliates. A Copixio account that shares copixio.com/@handle with its community. People who
// sign up with it get extra free trial days; the affiliate earns a fixed commission once for each of them who pays.
const AffiliateSchema = new Schema(
  {
    userId: { type: Id, ref: "User", required: true, unique: true },
    handle: { type: String, required: true, unique: true, lowercase: true, trim: true, match: /^[a-z0-9_]{3,20}$/ },
    community: { type: String, trim: true, maxlength: 160, default: "" }, // where they will share the link
    payoutAddress: { type: String, trim: true, maxlength: 64, default: "" }, // USDT (TRC20) for withdrawals
    activatedAt: { type: Date, default: () => new Date() }, // the 30-day window for the first sign-up runs from here
    status: { type: String, enum: ["active", "disabled"], default: "active" },
  },
  { timestamps: true }
);
// one commission per referred user, made when an admin approves that user's first paid payment
const AffCommissionSchema = new Schema(
  {
    affiliateId: { type: Id, ref: "Affiliate", required: true, index: true },
    userId: { type: Id, ref: "User", required: true, unique: true },
    paymentId: { type: Id, ref: "Payment" },
    amount: { type: Number, required: true },
  },
  { timestamps: true }
);
// money sent to an affiliate (recorded by an admin after paying them)
const AffPayoutSchema = new Schema(
  {
    affiliateId: { type: Id, ref: "Affiliate", required: true, index: true },
    amount: { type: Number, required: true, min: 0.01 },
    note: { type: String, trim: true, maxlength: 300 },
    by: { type: Id, ref: "User" },
  },
  { timestamps: true }
);

// 25 Nov: an order for the MetaTrader 5 EA. queued -> sent (the EA took it) -> done | failed | expired. At most once: a sent command is never sent again.
const Mt5CommandSchema = new Schema(
  {
    userId: { type: Id, required: true, index: true },
    exchangeId: { type: Id, required: true, index: true },
    tradeId: { type: Id, default: null },
    kind: { type: String, enum: ["open", "close", "modify"], required: true },
    params: Schema.Types.Mixed,
    status: { type: String, enum: ["queued", "sent", "done", "failed", "expired"], default: "queued", index: true },
    sentAt: Date, doneAt: Date,
    result: Schema.Types.Mixed, // { ok, ticket, price, volume, message }
  },
  { timestamps: true }
);
Mt5CommandSchema.index({ createdAt: 1 }, { expireAfterSeconds: 3 * 86400 });

// 1 Dec (Phase 3): a passkey (WebAuthn credential) that signs the user in without a password. Only the PUBLIC key is
// stored; the private key never leaves the user's phone / laptop / security key.
const PasskeySchema = new Schema(
  {
    userId: { type: Id, ref: "User", required: true, index: true },
    credId: { type: String, required: true, unique: true }, // base64url
    publicKey: { type: String, required: true }, // base64url COSE key
    counter: { type: Number, default: 0 },
    transports: { type: [String], default: [] },
    name: { type: String, maxlength: 60, default: "Passkey" },
    deviceType: String, // singleDevice | multiDevice (synced, e.g. iCloud / Google Password Manager)
    backedUp: Boolean,
    lastUsedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const User = models.User || model("User", UserSchema);
export const Session = models.Session || model("Session", SessionSchema);
export const Token = models.Token || model("Token", TokenSchema);
export const Exchange = models.Exchange || model("Exchange", ExchangeSchema);
export const Telegram = models.Telegram || model("Telegram", TelegramSchema);
export const Group = models.Group || model("Group", GroupSchema);
export const WhatsApp = models.WhatsApp || model("WhatsApp", WhatsAppSchema);
export const Signal = models.Signal || model("Signal", SignalSchema);
export const Trade = models.Trade || model("Trade", TradeSchema);
export const Mt5Command = models.Mt5Command || model("Mt5Command", Mt5CommandSchema);
export const Payment = models.Payment || model("Payment", PaymentSchema);
export const Affiliate = models.Affiliate || model("Affiliate", AffiliateSchema);
export const AffCommission = models.AffCommission || model("AffCommission", AffCommissionSchema);
export const AffPayout = models.AffPayout || model("AffPayout", AffPayoutSchema);
export const Passkey = models.Passkey || model("Passkey", PasskeySchema);

// 3 Dec: proof of what each user agreed to, never edited or deleted: the Terms at sign-up (or later, when they change)
// and the slippage protection note per group. ip / ua are what nginx passed for that request.
const ConsentSchema = new Schema(
  {
    userId: { type: Id, ref: "User", required: true, index: true },
    kind: { type: String, enum: ["terms", "slippage"], required: true, immutable: true },
    version: { type: String, default: null, immutable: true }, // terms: TERMS_VERSION
    statement: { type: String, default: null, immutable: true }, // the exact sentence the user ticked
    email: { type: String, default: null, immutable: true }, // the account email at that moment
    emailVerified: { type: Boolean, default: false, immutable: true }, // false at sign-up until the email code is entered
    groupId: { type: Id, default: null, immutable: true }, // slippage: the group
    value: { type: Number, default: null, immutable: true }, // slippage: the % the user confirmed
    via: { type: String, default: null, immutable: true }, // "signup" | "email-confirmed" | "app"
    ip: { type: String, immutable: true },
    ua: { type: String, immutable: true },
    lang: { type: String, immutable: true }, // Accept-Language
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
ConsentSchema.index({ userId: 1, kind: 1, createdAt: -1 });
// an audit record: never changed or removed by the app
for (const op of ["updateOne", "updateMany", "findOneAndUpdate", "replaceOne", "deleteOne", "deleteMany", "findOneAndDelete"])
  ConsentSchema.pre(op, function () { throw new Error("Consent records cannot be changed or deleted"); });
export const Consent = models.Consent || model("Consent", ConsentSchema);

// Plans: what each one allows. Before a plan is paid the user can set everything up (no trading).
export const PLANS = {
  none: { name: "No plan", price: 0, groups: 0, exchanges: 1, open: 0 },
  // 3 Dec (owner): new prices and limits. groups/exchanges 1000 = shown as "Unlimited"; Desk open trades are capped at
  // 100 on purpose so one account cannot load the server with unlimited positions.
  starter: { name: "Starter", price: 14.99, groups: 2, exchanges: 1, open: 10 },
  pro: { name: "Pro", price: 24.99, groups: 10, exchanges: 5, open: 25 },
  desk: { name: "Desk", price: 99.99, groups: 100, exchanges: 1000, open: 100 }, // 3 Dec: channels capped at 100 too
};
export const planOf = (u) => (u?.plan && u.plan !== "none" && u.planUntil && new Date(u.planUntil) > new Date() ? u.plan : "none");
