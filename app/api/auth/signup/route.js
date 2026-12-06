import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { Consent, User } from "@/lib/models";
import { SIGNUP_STATEMENT, TERMS_VERSION, consentMeta } from "@/lib/terms";
import { inviterFor } from "@/lib/referral";
import { liveAffiliate, trialBonus } from "@/lib/affiliate";
import { cookies } from "next/headers";
import { clientMeta, codeSignup, createSession, hashPassword, issueCode, issueToken, sameOrigin } from "@/lib/auth";
import { limit } from "@/lib/rate";
import { sendCodeEmail, sendVerifyEmail } from "@/lib/mail";

const Body = z.object({
  name: z.string().trim().min(1, "Enter your name").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(200),
  password: z.string().min(10, "Use at least 10 characters").max(200),
  plan: z.enum(["starter", "pro", "desk"]).optional(),
  ref: z.string().trim().max(20).optional(), // 3 Dec: a friend's invite code
  aff: z.string().trim().max(20).optional(), // 6 Dec: the affiliate handle from copixio.com/@handle
  // 3 Dec (owner): no account without accepting the Terms of Use and the Risk Disclaimer
  agree: z.boolean({ required_error: "To create an account, accept the Terms of Use and the Risk Disclaimer." })
    .refine((v) => v === true, "To create an account, accept the Terms of Use and the Risk Disclaimer."),
});

export async function POST(req) {
  if (!(await sameOrigin(req))) return NextResponse.json({ error: "Request refused." }, { status: 403 });
  const { ip } = await clientMeta();
  if (!(await limit(`signup:${ip}`, 8, 3600, { failClosed: true })))
    return NextResponse.json({ error: "Too many sign-ups from this network. Try again in an hour." }, { status: 429 });

  let body;
  try { body = Body.parse(await req.json()); }
  catch (e) {
    const issue = e?.issues?.[0];
    return NextResponse.json({ error: issue?.message || "Check the form and try again.", field: issue?.path?.[0] }, { status: 400 });
  }

  await db();
  const codeOn = codeSignup();
  const existing = await User.findOne({ email: body.email });
  // 24 Nov: with sign-up codes on, an account that never confirmed its email can sign up again (new name/password)
  if (existing && !(codeOn && !existing.emailVerifiedAt))
    return NextResponse.json({ error: "An account with this email already exists. Sign in instead.", field: "email" }, { status: 409 });

  // Free trial: Starter limits for TRIAL_DAYS (7) from sign-up, so a new user's bot trades as soon as it is set up.
  // TRIAL_DAYS=0 turns it off (pay first). With codes on it starts again when the email is confirmed.
  const trialDays = Number(process.env.TRIAL_DAYS ?? 7);
  const trial = trialDays > 0 ? { plan: "starter", planUntil: new Date(Date.now() + trialDays * 864e5), trial: true } : {};
  const fields = { name: body.name, email: body.email, passwordHash: await hashPassword(body.password), wantedPlan: body.plan || null, ...trial,
    termsVersion: TERMS_VERSION, termsAcceptedAt: new Date() };
  const user = existing ? Object.assign(existing, fields) : new User(fields);
  if (body.ref && !user.referredBy) user.referredBy = await inviterFor(body.ref, body.email);
  // 6 Dec (owner/Raid): came through an affiliate link -> extra free trial days (the affiliate earns when this user pays)
  if (!user.affiliateId) {
    const aff = await liveAffiliate(body.aff || (await cookies()).get("cx_aff")?.value);
    if (aff && String(aff.userId) !== String(user._id)) user.affiliateId = aff._id;
  }
  if (user.trial && trialDays > 0 && trialBonus(user)) user.planUntil = new Date(Date.now() + (trialDays + trialBonus(user)) * 864e5);
  // the proof first, then the account flag (a failure in between leaves no flag without proof)
  await Consent.create({ userId: user._id, kind: "terms", version: TERMS_VERSION, statement: SIGNUP_STATEMENT, email: body.email,
    emailVerified: false, via: "signup", ...(await consentMeta(req)) });
  await user.save();

  // 24 Nov: the account opens only after the 6-digit code from the email is entered (no session before that)
  if (codeOn) {
    if (!(await limit(`code-send:${user.email}`, 6, 3600, { failClosed: true })))
      return NextResponse.json({ error: "We already sent several codes to this email. Check spam, or try again in an hour." }, { status: 429 });
    const code = await issueCode(user._id);
    const mail = await sendCodeEmail(user.email, code).catch((e) => { console.log(`[mail] code to ${user.email} failed: ${e.message}`); return { sent: false }; });
    if (!mail.sent) return NextResponse.json({ error: "We could not send the confirmation email. Try again in a minute." }, { status: 502 });
    return NextResponse.json({ ok: true, next: "code", email: user.email });
  }
  const token = await issueToken(user._id, "verify", 24);
  const mail = await sendVerifyEmail(user.email, token).catch(() => ({ sent: false }));
  await createSession(user._id);
  return NextResponse.json({ ok: true, verifyMailSent: mail.sent });
}
