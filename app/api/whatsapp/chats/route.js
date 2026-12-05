// 6 Dec: the user's WhatsApp groups (GET, ?fresh=1 to read them again) and adding one as a signal group (POST {jid}).
// Only groups the linked WhatsApp is really in can be added.
import { z } from "zod";
import { db } from "@/lib/db";
import { Group, WhatsApp } from "@/lib/models";
import { apiUser, bad, ok } from "@/lib/session-user";
import { limit } from "@/lib/rate";
import { groupView } from "@/lib/views";
import { waGroups } from "@/lib/wa";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req) {
  const [user, deny] = await apiUser(req);
  if (deny) return deny;
  await db();
  const w = await WhatsApp.findOne({ userId: user._id, status: "connected" }, { _id: 1 }).lean();
  if (!w) return bad("Connect WhatsApp first.", 409);
  let fresh = new URL(req.url).searchParams.get("fresh") === "1";
  if (fresh && !(await limit(`wa-fresh:${user._id}`, 6, 600))) fresh = false; // a re-read asks WhatsApp; keep it rare
  if (!(await limit(`wa-chats:${user._id}`, 60, 600))) return bad("Too many requests. Wait a few minutes.", 429);
  const list = await waGroups(String(user._id), fresh);
  if (!list) return bad("WhatsApp did not send your groups yet. Try again in a moment.", 503);
  const have = new Set((await Group.find({ userId: user._id, source: "whatsapp" }, { chatId: 1 }).lean()).map((g) => g.chatId));
  return ok({ chats: list.map((g) => ({ ...g, chatId: `wa:${g.jid}`, added: have.has(`wa:${g.jid}`) })) });
}

const Body = z.object({ jid: z.string().regex(/^[0-9-]{5,40}@g\.us$/) });

export async function POST(req) {
  const [user, deny] = await apiUser(req, { write: true });
  if (deny) return deny;
  let b;
  try { b = Body.parse(await req.json()); } catch { return bad("That group could not be added."); }
  if (!(await limit(`wa-add:${user._id}`, 60, 600))) return bad("Too many requests. Wait a few minutes.", 429);
  await db();
  const w = await WhatsApp.findOne({ userId: user._id, status: "connected" }, { phone: 1 }).lean();
  if (!w) return bad("Connect WhatsApp first.", 409);
  const g0 = (await waGroups(String(user._id)))?.find((x) => x.jid === b.jid);
  if (!g0) return bad("That group is not in your WhatsApp any more.", 404);
  if ((await Group.countDocuments({ userId: user._id })) >= 200) return bad("You can follow at most 200 groups.", 403);
  const chatId = `wa:${b.jid}`;
  const g = await Group.findOneAndUpdate(
    { userId: user._id, chatId },
    { $setOnInsert: { userId: user._id, chatId, enabled: false, kind: "group", source: "whatsapp" }, $set: { title: g0.title, waPhone: w.phone || null } },
    { upsert: true, new: true }
  ).lean();
  return ok({ group: groupView(g) });
}
