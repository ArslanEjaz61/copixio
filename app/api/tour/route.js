import { db } from "@/lib/db";
import { User } from "@/lib/models";
import { apiUser, ok } from "@/lib/session-user";

// 3 Dec: the welcome tour was finished or skipped; it no longer starts by itself (it can be replayed from the menu)
export async function POST(req) {
  const [user, deny] = await apiUser(req, { write: true });
  if (deny) return deny;
  await db();
  await User.updateOne({ _id: user._id }, { $set: { tourDoneAt: new Date() } });
  return ok();
}
