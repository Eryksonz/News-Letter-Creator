import crypto from "crypto";

function getUnsubscribeSecret(): string {
  return (
    (process.env.UNSUBSCRIBE_SECRET || "").trim() ||
    (process.env.BETTER_AUTH_SECRET || "").trim() ||
    (process.env.SESSION_SECRET || "").trim() ||
    "dev-insecure-unsubscribe-secret-change-in-prod"
  );
}

export interface UnsubscribePayload {
  subId: string;
  email: string;
}

/**
 * Create a tamper-proof HMAC-SHA256 one-click unsubscribe token.
 * Does not expire quickly (valid long-term so older emails still unsubscribe cleanly per RFC 8058).
 */
export function signUnsubscribeToken(payload: UnsubscribePayload): string {
  const cleanEmail = payload.email.trim().toLowerCase();
  const body = Buffer.from(
    JSON.stringify({ subId: payload.subId, email: cleanEmail }),
    "utf-8"
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getUnsubscribeSecret())
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

export function verifyUnsubscribeToken(token: string): UnsubscribePayload | null {
  if (!token || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expected = crypto
    .createHmac("sha256", getUnsubscribeSecret())
    .update(body)
    .digest("base64url");

  const sigBuf = Buffer.from(sig, "utf-8");
  const expBuf = Buffer.from(expected, "utf-8");
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(body, "base64url").toString("utf-8")
    ) as Partial<UnsubscribePayload>;
    if (!parsed.email || typeof parsed.email !== "string") return null;
    return {
      subId: String(parsed.subId || ""),
      email: parsed.email.trim().toLowerCase(),
    };
  } catch {
    return null;
  }
}

export function buildUnsubscribeUrl(
  appUrl: string,
  payload: UnsubscribePayload
): string {
  const base = appUrl.trim().replace(/\/+$/, "");
  const token = signUnsubscribeToken(payload);
  return `${base}/api/unsubscribe?token=${encodeURIComponent(token)}`;
}
