// 1 Dec (Phase 3): passkey sign-in (WebAuthn, @simplewebauthn/server). The relying party is the site in APP_URL
// (copixio.com): a passkey made here works only here. Challenges live in Redis for 5 minutes and are used once.
import "server-only";
import crypto from "node:crypto";
import { redis } from "./redis";

const site = () => new URL(process.env.APP_URL || "http://localhost:3000");
export const rp = () => ({ rpName: "Copixio", rpID: site().hostname, origin: site().origin });
export const CHALLENGE_S = 300;

export async function keepChallenge(key, challenge) {
  await redis().set(`pk:${key}`, challenge, "EX", CHALLENGE_S);
}
// read once: a challenge can never be answered twice
export async function takeChallenge(key) {
  return redis().getdel(`pk:${key}`); // atomic: two answers racing get it at most once
}
export const newChallengeId = () => crypto.randomBytes(24).toString("base64url");
export const PK_COOKIE = "cx_pk";
