// 1 Dec (Phase 3): the people who posted in a group (from its signal log), for "Who can post signals" -> Chosen people.
import mongoose from "mongoose";
import { db } from "@/lib/db";
import { Group, Signal } from "@/lib/models";
import { apiUser, bad, ok } from "@/lib/session-user";

export async function GET(req, { params }) {
  const [user, deny] = await apiUser(req);
  if (deny) return deny;
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return bad("Not found.", 404);
  await db();
  const g = await Group.findOne({ _id: id, userId: user._id }, { _id: 1 }).lean();
  if (!g) return bad("Not found.", 404);
  const rows = await Signal.aggregate([
    { $match: { userId: user._id, groupId: g._id, senderId: { $type: "string" } } },
    { $sort: { createdAt: -1 } },
    { $limit: 2000 },
    { $group: { _id: "$senderId", name: { $first: "$senderName" }, n: { $sum: 1 }, last: { $first: "$createdAt" } } },
    { $sort: { n: -1 } },
    { $limit: 100 },
  ]);
  return ok({ senders: rows.map((r) => ({ id: r._id, name: r.name || `User ${r._id}`, n: r.n, last: r.last })) });
}
