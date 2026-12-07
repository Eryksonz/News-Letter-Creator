import crypto from "crypto";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";

export const GH_SESSION_COOKIE = "briefing_gh_session";
export const GH_STATE_COOKIE = "briefing_gh_state";

/**
 * Resolve the exact live origin of the current request (e.g. https://your-app.vercel.app
 * or http://localhost:3000) so GitHub OAuth always redirects back to the website the user
 * is actually visiting, even if NEXT_PUBLIC_APP_URL is unset or still set to localhost.
 */
export function getRequestOrigin(req: NextRequest): string {
  const fwdHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = fwdHost || req.headers.get("host")?.trim();
  if (host) {
    const fwdProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const isLocal = host.startsWith("localhost") || host.startsWith("127.0.0.1");
    const proto = fwdProto || (isLocal ? "http" : "https");
    return `${proto}://${host}`;
  }
  const configured = (
    process.env.NEXT_APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.BETTER_AUTH_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  if (configured) {
    return /^https?:\/\//i.test(configured) ? configured : `https://${configured}`;
  }
  return req.nextUrl.origin;
}

export interface GitHubSessionUser {
  login: string;
  name: string;
  avatarUrl: string;
  email: string | null;
}

export interface GitHubSession extends GitHubSessionUser {
  accessToken: string;
}

export function isGitHubOAuthConfigured(): boolean {
  return Boolean(
    (process.env.GITHUB_CLIENT_ID || "").trim() &&
      (process.env.GITHUB_CLIENT_SECRET || "").trim()
  );
}

function deriveKey(): Buffer {
  const secret =
    (process.env.SESSION_SECRET || "").trim() ||
    (process.env.GITHUB_CLIENT_SECRET || "").trim() ||
    "local-dev-briefing-studio-ephemeral-secret";
  return crypto.createHash("sha256").update(secret).digest();
}

export function sealSession(payload: GitHubSession): string {
  const key = deriveKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf-8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function unsealSession(token: string): GitHubSession | null {
  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length < 28) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const decipher = crypto.createDecipheriv("aes-256-gcm", deriveKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const parsed = JSON.parse(decrypted.toString("utf-8")) as GitHubSession;
    if (!parsed?.accessToken || !parsed?.login) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function getGitHubSession(): Promise<GitHubSession | null> {
  const store = await cookies();
  const raw = store.get(GH_SESSION_COOKIE)?.value;
  if (!raw) return null;
  return unsealSession(raw);
}
