// 6 Dec (owner): WhatsApp signals. GET -> the account (+ the QR picture while linking); POST {action: start | cancel |
// logout}. The user scans the QR in WhatsApp → Settings → Linked devices; workers/whatsapp.mjs holds the connection.
import { z } from "zod";
import { db } from "@/lib/db";
import { Exchange, Group, WhatsApp } from "@/lib/models";
import { clientMeta } from "@/lib/auth";
import { limit } from "@/lib/rate";
import { apiUser, bad, ok } from "@/lib/session-user";
import { announce, redis } from "@/lib/redis";
import { waLinkState, waTell, waView } from "@/lib/wa";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req) {
  const [user, deny] = await apiUser(req);
  if (deny) return deny;
  await db();
  const w = await WhatsApp.findOne({ userId: user._id }).lean();
  if (w?.status === "connected") return ok({ status: "connected", whatsapp: waView(w) });
  const live = await waLinkState(String(user._id));
  if (live.status === "connected") return ok({ status: "connected", whatsapp: waView(await WhatsApp.findOne({ userId: user._id }).lean()) });
  return ok({ ...live, whatsapp: waView(w) });
}

const Body = z.object({ action: z.enum(["start", "cancel", "logout"]) });

export async function POST(req) {
  const [user, deny] = await apiUser(req, { write: true });
  if (deny) return deny;
  let b;
  try { b = Body.parse(await req.json()); } catch { return bad("Bad request."); }
  const uid = String(user._id);
  await db();

  if (b.action === "start") {
    if (!(await Exchange.exists({ userId: user._id, status: "ok" }))) return bad("Connect your exchange first, then WhatsApp.", 409);
    if (await WhatsApp.exists({ userId: user._id, status: "connected" })) return bad("WhatsApp is already connected. Disconnect it first to link another number.", 409);
    const { ip } = await clientMeta();
    const okUser = await limit(`wa-qr:${uid}`, 12, 3600, { failClosed: true });
    const okIp = await limit(`wa-qr-ip:${ip}`, 20, 3600, { failClosed: true });
    if (!okUser || !okIp) return bad("Too many QR codes requested. Try again in a while.", 429);
    await WhatsApp.updateOne({ userId: user._id }, { $set: { status: "linking", lastError: null }, $setOnInsert: { userId: user._id } }, { upsert: true });
    try {
      await redis().del(`wa:qr:${uid}`);
      await redis().set(`wa:st:${uid}`, "linking", "EX", 600);
      await waTell("link", uid);
    } catch { return bad("Copixio could not start WhatsApp. Try again.", 503); }
    return ok({ status: "linking" });
  }
  if (b.action === "cancel") {
    await waTell("cancel", uid).catch(() => {});
    await redis().del(`wa:st:${uid}`, `wa:qr:${uid}`).catch(() => {});
    await WhatsApp.deleteOne({ userId: user._id, status: { $ne: "connected" } });
    return ok({ status: "none" });
  }
  // logout: the device is removed from the user's WhatsApp and its groups stop trading
  try { await waTell("logout", uid); } catch { return bad("Copixio could not reach WhatsApp. Try again in a moment.", 503); }
  await WhatsApp.deleteOne({ userId: user._id });
  await Group.updateMany({ userId: user._id, source: "whatsapp", enabled: true }, { $set: { enabled: false } });
  await redis().del(`wa:st:${uid}`, `wa:qr:${uid}`, `wa:groups:${uid}`).catch(() => {});
  await announce("groups", user._id);
  return ok({ status: "none", whatsapp: { status: "none" } });
}
