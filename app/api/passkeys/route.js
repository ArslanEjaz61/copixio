// 1 Dec (Phase 3): the signed-in user's passkeys.
// GET                                      -> the list
// POST { step: "options" }                 -> registration options for the browser (startRegistration)
// POST { step: "verify", response, name }  -> checks the new passkey and saves its public key
// DELETE ?id=<passkey>                     -> removes one
import mongoose from "mongoose";
import { z } from "zod";
import { generateRegistrationOptions, verifyRegistrationResponse } from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { db } from "@/lib/db";
import { Passkey } from "@/lib/models";
import { apiUser, bad, ok } from "@/lib/session-user";
import { limit } from "@/lib/rate";
import { keepChallenge, rp, takeChallenge } from "@/lib/passkeys";

export const runtime = "nodejs";
const view = (k) => ({ id: String(k._id), name: k.name, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt, synced: k.deviceType === "multiDevice" });

export async function GET(req) {
  const [user, deny] = await apiUser(req);
  if (deny) return deny;
  await db();
  const keys = await Passkey.find({ userId: user._id }).sort({ createdAt: 1 }).lean();
  return ok({ passkeys: keys.map(view) });
}

const Body = z.discriminatedUnion("step", [
  z.object({ step: z.literal("options") }),
  z.object({ step: z.literal("verify"), response: z.record(z.any()), name: z.string().trim().max(60).optional() }),
]);

export async function POST(req) {
  const [user, deny] = await apiUser(req, { write: true });
  if (deny) return deny;
  if (!(await limit(`pk-reg:${user._id}`, 20, 600))) return bad("Too many tries. Wait a few minutes.", 429);
  let b;
  try { b = Body.parse(await req.json()); } catch { return bad("That request was not understood."); }
  await db();
  const { rpName, rpID, origin } = rp();

  if (b.step === "options") {
    if ((await Passkey.countDocuments({ userId: user._id })) >= 10) return bad("You already have 10 passkeys. Remove one first.", 409);
    const existing = await Passkey.find({ userId: user._id }, { credId: 1, transports: 1 }).lean();
    const options = await generateRegistrationOptions({
      rpName, rpID,
      userName: user.email,
      userDisplayName: user.name || user.email,
      userID: new TextEncoder().encode(String(user._id)),
      attestationType: "none",
      excludeCredentials: existing.map((k) => ({ id: k.credId, transports: k.transports })),
      // a discoverable passkey, so the sign-in page needs no email first
      authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
    });
    await keepChallenge(`reg:${user._id}`, options.challenge);
    return ok({ options });
  }

  const challenge = await takeChallenge(`reg:${user._id}`);
  if (!challenge) return bad("That took too long. Try adding the passkey again.", 410);
  let v;
  try {
    v = await verifyRegistrationResponse({ response: b.response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: false });
  } catch (e) { return bad(`The passkey could not be checked: ${String(e.message).slice(0, 160)}`); }
  if (!v.verified || !v.registrationInfo) return bad("The passkey could not be checked.");
  const { credential, credentialDeviceType, credentialBackedUp } = v.registrationInfo;
  try {
    const k = await Passkey.create({
      userId: user._id, credId: credential.id, publicKey: isoBase64URL.fromBuffer(credential.publicKey), counter: credential.counter || 0,
      transports: credential.transports || b.response?.response?.transports || [], name: b.name || "Passkey",
      deviceType: credentialDeviceType, backedUp: credentialBackedUp,
    });
    return ok({ passkey: view(k.toObject()) });
  } catch (e) {
    if (e?.code === 11000) return bad("This passkey is already added.", 409);
    throw e;
  }
}

export async function DELETE(req) {
  const [user, deny] = await apiUser(req, { write: true });
  if (deny) return deny;
  const id = new URL(req.url).searchParams.get("id");
  if (!mongoose.isValidObjectId(id)) return bad("Not found.", 404);
  await db();
  const r = await Passkey.deleteOne({ _id: id, userId: user._id });
  return r.deletedCount ? ok() : bad("Not found.", 404);
}
