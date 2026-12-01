// 1 Dec: Discord linking. POST -> a one-time code the user posts in their channel; GET ?code= -> the group once the bot
// (workers/discord.mjs) has seen the code there; GET -> whether Discord is set up, the bot's invite link, linked channels.
import mongoose from "mongoose";
import { db } from "@/lib/db";
import { Group } from "@/lib/models";
import { apiUser, bad, ok } from "@/lib/session-user";
import { redis } from "@/lib/redis";
import { limit } from "@/lib/rate";
import { groupView } from "@/lib/views";
import { discordReady, inviteUrl, newLinkCode, LINK_TTL_S } from "@/lib/discord";

export const runtime = "nodejs";

export async function GET(req) {
  const [user, deny] = await apiUser(req);
  if (deny) return deny;
  const code = new URL(req.url).searchParams.get("code");
  await db();
  if (code) {
    if (!/^cx-[A-Z0-9]{6}$/.test(code)) return bad("Not found.", 404);
    const owner = await redis().get(`dclink:${code}`).catch(() => null);
    const done = await redis().get(`dclinkdone:${code}`).catch(() => null);
    if (done) {
      const [uid, gid, err] = done.split("|");
      if (uid !== String(user._id)) return bad("Not found.", 404);
      if (err) return ok({ status: "error", error: err });
      const g = mongoose.isValidObjectId(gid) ? await Group.findOne({ _id: gid, userId: user._id }).lean() : null;
      return ok({ status: "linked", group: g ? groupView(g) : null });
    }
    if (owner !== String(user._id)) return ok({ status: "expired" });
    return ok({ status: "waiting" });
  }
  const n = await Group.countDocuments({ userId: user._id, source: "discord" });
  return ok({ ready: discordReady(), invite: inviteUrl(), channels: n });
}

export async function POST(req) {
  const [user, deny] = await apiUser(req, { write: true });
  if (deny) return deny;
  if (!discordReady()) return bad("Discord is not switched on for Copixio yet.", 409);
  if (!(await limit(`dc-code:${user._id}`, 10, 600))) return bad("Too many codes. Wait a few minutes.", 429);
  const code = newLinkCode();
  try { await redis().set(`dclink:${code}`, String(user._id), "EX", LINK_TTL_S); }
  catch { return bad("Copixio could not make a code. Try again.", 503); }
  return ok({ code, expiresIn: LINK_TTL_S });
}
