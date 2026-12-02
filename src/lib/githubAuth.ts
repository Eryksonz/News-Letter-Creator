import crypto from "crypto";
import { cookies } from "next/headers";

export const GH_SESSION_COOKIE = "briefing_gh_session";
export const GH_STATE_COOKIE = "briefing_gh_state";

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
