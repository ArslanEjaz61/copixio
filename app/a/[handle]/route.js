import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { AFF_BONUS_DAYS, liveAffiliate } from "@/lib/affiliate";

// 6 Dec (owner/Raid): copixio.com/@handle lands here (next.config rewrite). A live link is remembered for 30 days in a
// cookie and opens sign-up with the handle; an unknown or expired link opens plain sign-up.
export async function GET(req, { params }) {
  const { handle } = await params;
  const base = process.env.APP_URL || req.nextUrl.origin;
  await db();
  const aff = await liveAffiliate(handle).catch(() => null);
  if (!aff) return NextResponse.redirect(new URL("/signup", base));
  const res = NextResponse.redirect(new URL(`/signup?aff=${aff.handle}&bonus=${AFF_BONUS_DAYS}`, base));
  res.cookies.set("cx_aff", aff.handle, { path: "/", maxAge: 30 * 86400, sameSite: "lax", secure: process.env.NODE_ENV === "production", httpOnly: true });
  return res;
}
