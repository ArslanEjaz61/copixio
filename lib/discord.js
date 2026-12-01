// 1 Dec: Discord signals, the official way. The Copixio bot sits in the USER'S OWN server; the user follows the signal
// community's announcement channel into one of its channels (Discord's "Follow"), and links that channel to Copixio by
// posting a one-time code in it (only someone who can post there can link it). workers/discord.mjs reads the channel.
// A user's own account is never logged in: self-bots break Discord's terms and get accounts banned.
import crypto from "node:crypto";

// a bot token starts with the bot's user id (= the application id) in base64
export function discordAppId() {
  if (process.env.DISCORD_APP_ID) return process.env.DISCORD_APP_ID;
  const t = process.env.DISCORD_BOT_TOKEN || "";
  try { const id = Buffer.from(t.split(".")[0], "base64").toString("utf8"); return /^\d{15,22}$/.test(id) ? id : null; } catch { return null; }
}
export const discordReady = () => !!(process.env.DISCORD_BOT_TOKEN && discordAppId());

// View Channels (1024) + Send Messages (2048, for the "linked" reply) + Read Message History (65536)
export const BOT_PERMS = 1024 + 2048 + 65536;
export function inviteUrl() {
  const id = discordAppId();
  return id ? `https://discord.com/oauth2/authorize?client_id=${id}&scope=bot&permissions=${BOT_PERMS}` : null;
}

// link codes: "cx-" + 6 characters without look-alikes; Redis dclink:<code> -> userId for 15 minutes
const ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const LINK_TTL_S = 900;
export const newLinkCode = () => "cx-" + Array.from(crypto.randomBytes(6), (b) => ABC[b % ABC.length]).join("");
export const LINK_RE = /\b(cx-[A-HJ-NP-Z2-9]{6})\b/i;
export const chatIdOf = (channelId) => `dc:${channelId}`;
