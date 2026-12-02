import { NextResponse } from "next/server";
import { GH_SESSION_COOKIE } from "@/lib/githubAuth";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(GH_SESSION_COOKIE);
  return res;
}
