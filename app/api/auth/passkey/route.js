// 1 Dec (Phase 3): sign in with a passkey, no email or password.
// POST { step: "options" }            -> a challenge (its id in an httpOnly cookie, 5 min) for startAuthentication
// POST { step: "verify", response }   -> the passkey's signature is checked against its stored public key -> session
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { generateAuthenticationOptions, verifyAuthenticationResponse } from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { db } from "@/lib/db";
import { Passkey, User } from "@/lib/models";
import { clientMeta, createSession, sameOrigin } from "@/lib/auth";
import { limit } from "@/lib/rate";
import { CHALLENGE_S, keepChallenge, newChallengeId, PK_COOKIE, rp, takeChallenge } from "@/lib/passkeys";

export const runtime = "nodejs";
const NO = "That passkey was not accepted. Try again, or sign in with your email and password.";
const err = (error, status = 400) => NextResponse.json({ error }, { status });

const Body = z.discriminatedUnion("step", [
  z.object({ step: z.literal("options") }),
  z.object({ step: z.literal("verify"), response: z.record(z.any()) }),
]);

export async function POST(req) {
  if (!(await sameOrigin(req))) return err("Request refused.", 403);
  const { ip } = await clientMeta();
  if (!(await limit(`pk-login:ip:${ip}`, 40, 900, { failClosed: true }))) return err("Too many attempts. Wait 15 minutes, then try again.", 429);
  let b;
  try { b = Body.parse(await req.json()); } catch { return err(NO); }
  const { rpID, origin } = rp();
  const jar = await cookies();

  if (b.step === "options") {
    const options = await generateAuthenticationOptions({ rpID, userVerification: "preferred" }); // no allowCredentials: any passkey for this site
    const id = newChallengeId();
    await keepChallenge(`auth:${id}`, options.challenge);
    jar.set(PK_COOKIE, id, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/api/auth/passkey", maxAge: CHALLENGE_S });
    return NextResponse.json({ ok: true, options });
  }

  const id = jar.get(PK_COOKIE)?.value;
  jar.delete(PK_COOKIE);
  const challenge = id && id.length < 100 ? await takeChallenge(`auth:${id}`) : null;
  if (!challenge) return err("That took too long. Press “Sign in with a passkey” again.", 410);
  const credId = typeof b.response?.id === "string" ? b.response.id : "";
  if (!credId || credId.length > 1500) return err(NO, 401);
  await db();
  const key = await Passkey.findOne({ credId }).lean();
  if (!key) return err("This passkey is not linked to a Copixio account. Sign in with your password, then add it in Settings.", 401);
  let v;
  try {
    v = await verifyAuthenticationResponse({
      response: b.response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: false,
      credential: { id: key.credId, publicKey: isoBase64URL.toBuffer(key.publicKey), counter: key.counter || 0, transports: key.transports },
    });
  } catch { return err(NO, 401); }
  if (!v.verified) return err(NO, 401);
  const user = await User.findById(key.userId);
  if (!user) return err(NO, 401);
  await Passkey.updateOne({ _id: key._id }, { $set: { counter: v.authenticationInfo.newCounter, lastUsedAt: new Date() } });
  user.lastLoginAt = new Date();
  await user.save();
  await createSession(user._id);
  return NextResponse.json({ ok: true });
}
