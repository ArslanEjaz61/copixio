import { z } from "zod";
import { db } from "@/lib/db";
import { Affiliate } from "@/lib/models";
import { limit } from "@/lib/rate";
import { apiUser, bad, ok } from "@/lib/session-user";
import { affLink, handleProblem } from "@/lib/affiliate";
import { notify } from "@/lib/notify";

// 6 Dec (owner/Raid): become an affiliate (pick a handle -> copixio.com/@handle) and keep the payout details.
const Join = z.object({
  handle: z.string().trim().toLowerCase().max(20),
  community: z.string().trim().max(160).optional().default(""),
  payoutAddress: z.string().trim().max(64).optional().default(""),
});
const Edit = z.object({
  community: z.string().trim().max(160).optional(),
  payoutAddress: z.string().trim().max(64).optional(),
});
const TRON = /^T[1-9A-HJ-NP-Za-km-z]{33}$/; // a TRON (TRC20) address

export async function POST(req) {
  const [user, deny] = await apiUser(req, { write: true });
  if (deny) return deny;
  if (!(await limit(`aff-join:${user._id}`, 10, 3600, { failClosed: true }))) return bad("Too many tries. Wait a little.", 429);
  let b;
  try { b = Join.parse(await req.json()); } catch { return bad("Check the form."); }
  const why = handleProblem(b.handle);
  if (why) return bad(why, 400, { field: "handle" });
  if (b.payoutAddress && !TRON.test(b.payoutAddress)) return bad("That is not a TRON (TRC20) address. It starts with T and has 34 characters.", 400, { field: "payoutAddress" });
  await db();
  if (await Affiliate.exists({ userId: user._id })) return bad("You are already an affiliate.", 409);
  if (await Affiliate.exists({ handle: b.handle })) return bad("That name is taken. Pick another.", 409, { field: "handle" });
  try {
    await Affiliate.create({ userId: user._id, handle: b.handle, community: b.community, payoutAddress: b.payoutAddress });
  } catch (e) {
    if (e?.code === 11000) return bad("That name is taken. Pick another.", 409, { field: "handle" });
    throw e;
  }
  if (process.env.ADMIN_NOTIFY_CHAT && process.env.TG_BOT_TOKEN)
    await notify({ notifyChatId: process.env.ADMIN_NOTIFY_CHAT }, `🤝 New affiliate: ${user.email} · ${affLink(b.handle)}${b.community ? `\n${b.community}` : ""}`).catch(() => {});
  return ok({ link: affLink(b.handle) });
}

export async function PATCH(req) {
  const [user, deny] = await apiUser(req, { write: true });
  if (deny) return deny;
  if (!(await limit(`aff-edit:${user._id}`, 20, 3600))) return bad("Too many changes. Wait a little.", 429);
  let b;
  try { b = Edit.parse(await req.json()); } catch { return bad("Check the form."); }
  if (b.payoutAddress && !TRON.test(b.payoutAddress)) return bad("That is not a TRON (TRC20) address. It starts with T and has 34 characters.", 400, { field: "payoutAddress" });
  await db();
  const set = {};
  if (b.community !== undefined) set.community = b.community;
  if (b.payoutAddress !== undefined) set.payoutAddress = b.payoutAddress;
  const r = await Affiliate.updateOne({ userId: user._id }, { $set: set });
  if (!r.matchedCount) return bad("You are not an affiliate yet.", 404);
  return ok();
}
