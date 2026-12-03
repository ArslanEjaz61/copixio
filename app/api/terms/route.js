import { db } from "@/lib/db";
import { Consent, User } from "@/lib/models";
import { apiUser, bad, ok } from "@/lib/session-user";
import { GATE_STATEMENT, TERMS_VERSION, consentMeta } from "@/lib/terms";

// 3 Dec: a signed-in user accepts the current Terms of Use + Risk Disclaimer (shown by app/app/layout.js when the
// version they accepted is not the current one). Every acceptance is kept in Consent as proof.
export async function POST(req) {
  const [user, deny] = await apiUser(req, { write: true });
  if (deny) return deny;
  const b = await req.json().catch(() => ({}));
  if (b.agree !== true || b.version !== TERMS_VERSION) return bad("Tick the box to accept the Terms of Use and the Risk Disclaimer.");
  await db();
  await Consent.create({ userId: user._id, kind: "terms", version: TERMS_VERSION, statement: GATE_STATEMENT, email: user.email,
    emailVerified: !!user.emailVerifiedAt, via: "app", ...(await consentMeta(req)) });
  await User.updateOne({ _id: user._id }, { $set: { termsVersion: TERMS_VERSION, termsAcceptedAt: new Date() } });
  return ok();
}
