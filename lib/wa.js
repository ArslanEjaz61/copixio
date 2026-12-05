// 6 Dec: helpers for the web side of WhatsApp. The connection itself lives in workers/whatsapp.mjs; the app asks it
// to do things over Redis (cx:wa) and reads what it wrote (wa:qr / wa:st / wa:groups).
import QRCode from "qrcode";
import { redis } from "@/lib/redis";

export const waTell = (op, userId) => redis().publish("cx:wa", JSON.stringify({ op, userId: String(userId) }));
export const maskPhone = (p) => (p ? `+${String(p).replace(/\d(?=\d{3})/g, "•")}` : null);
export const waView = (w) => (w ? { status: w.status, phone: maskPhone(w.phone), name: w.name || null } : { status: "none" });

// the live state while linking: the QR picture, or what happened to it
export async function waLinkState(userId) {
  const [st, qr] = await Promise.all([redis().get(`wa:st:${userId}`).catch(() => null), redis().get(`wa:qr:${userId}`).catch(() => null)]);
  const out = { status: st?.startsWith("error:") ? "error" : st || "none" };
  if (st?.startsWith("error:")) out.error = st.slice(6);
  if (out.status === "linking" && qr) out.qr = `data:image/svg+xml;base64,${Buffer.from(await QRCode.toString(qr, { type: "svg", margin: 1, errorCorrectionLevel: "M" })).toString("base64")}`;
  return out;
}

// the user's WhatsApp groups as the worker last read them; asks for a fresh read and waits a few seconds when missing
export async function waGroups(userId, fresh = false) {
  const key = `wa:groups:${userId}`;
  let raw = fresh ? null : await redis().get(key).catch(() => null);
  if (!raw) {
    if (fresh) await redis().del(key).catch(() => {});
    await waTell("groups", userId).catch(() => {});
    for (let i = 0; i < 20 && !raw; i++) { await new Promise((r) => setTimeout(r, 500)); raw = await redis().get(key).catch(() => null); }
  }
  try { return raw ? JSON.parse(raw) : null; } catch { return null; }
}
