import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { emailOTP, magicLink } from "better-auth/plugins";
import { headers } from "next/headers";
import {
  HAS_POSTGRES,
  confirmDoubleOptInForAuthUser,
  ensureSchema,
  getDbPool,
} from "./db";
import {
  renderAuthOtpEmail,
  renderMagicLinkEmail,
  sendTransactionalEmail,
} from "./brevo";

const isProd = process.env.NODE_ENV === "production";

function resolveBaseUrl(): string {
  const configured =
    (process.env.BETTER_AUTH_URL || "").trim() ||
    (process.env.NEXT_APP_URL || "").trim() ||
    (process.env.NEXT_PUBLIC_APP_URL || "").trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

function resolveTrustedOrigins(): string[] {
  const base = resolveBaseUrl();
  const origins = new Set<string>([base]);
  try {
    const parsed = new URL(base);
    if (parsed.hostname.startsWith("www.")) {
      origins.add(`${parsed.protocol}//${parsed.hostname.slice(4)}${parsed.port ? `:${parsed.port}` : ""}`);
    } else if (parsed.hostname !== "localhost" && parsed.hostname.includes(".")) {
      origins.add(`${parsed.protocol}//www.${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""}`);
    }
  } catch {
    // ignore malformed URL
  }
  return Array.from(origins);
}

function resolveSecret(): string {
  return (
    (process.env.BETTER_AUTH_SECRET || "").trim() ||
    (process.env.SESSION_SECRET || "").trim() ||
    "dev-only-better-auth-secret-please-set-in-env-32chars"
  );
}

/**
 * Self-managed Better Auth instance backed directly by our Neon Postgres Pool.
 * - Passwordless ONLY (no passwords stored; no external OAuth providers required)
 * - 6-digit single-use hashed Email OTP (5-min expiry, max 3 verification attempts)
 * - Single-use hashed Magic Link (5-min expiry, atomic 1-use verification)
 * - Postgres-persisted rate limiting on code requests and verification attempts
 * - Secure httpOnly session cookies
 * - Automatically completes newsletter double opt-in once the user verifies via email
 */
export const auth = betterAuth({
  appName: "Briefing Studio",
  baseURL: resolveBaseUrl(),
  basePath: "/api/auth",
  secret: resolveSecret(),
  ...(HAS_POSTGRES ? { database: getDbPool() } : {}),
  trustedOrigins: resolveTrustedOrigins(),

  // Passwordless only — never store passwords
  emailAndPassword: {
    enabled: false,
  },

  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 days
    updateAge: 60 * 60 * 24, // Refresh daily on activity
    cookieCache: {
      enabled: true,
      maxAge: 300,
    },
  },

  // Persisted Postgres rate limiting across serverless invocations
  rateLimit: {
    enabled: true,
    storage: HAS_POSTGRES ? "database" : "memory",
    window: 60,
    max: 30,
    customRules: {
      "/email-otp/send-verification-otp": {
        window: 300, // 5 min window
        max: 4, // max 4 OTP code sends per IP per 5 min
      },
      "/email-otp/check-verification-otp": {
        window: 300,
        max: 6,
      },
      "/sign-in/email-otp": {
        window: 300,
        max: 6,
      },
      "/sign-in/magic-link": {
        window: 300,
        max: 4,
      },
      "/magic-link/verify": {
        window: 300,
        max: 6,
      },
    },
  },

  advanced: {
    useSecureCookies: isProd,
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd,
      path: "/",
    },
  },

  databaseHooks: {
    session: {
      create: {
        after: async (session) => {
          // Whenever a passwordless session is created (via OTP or Magic Link),
          // the user has proven control of their inbox -> complete double opt-in!
          if (!HAS_POSTGRES || !session?.userId) return;
          try {
            const res = await getDbPool().query<{
              id: string;
              email: string;
              name: string;
            }>(`SELECT "id", "email", "name" FROM "user" WHERE "id" = $1 LIMIT 1`, [
              session.userId,
            ]);
            const u = res.rows[0];
            if (u?.email) {
              await confirmDoubleOptInForAuthUser({
                authUserId: u.id,
                email: u.email,
                name: u.name,
              });
            }
          } catch (err) {
            console.error("[AUTH HOOK] Failed to confirm double opt-in:", err);
          }
        },
      },
    },
  },

  plugins: [
    emailOTP({
      otpLength: 6,
      expiresIn: 300, // 5 minutes
      allowedAttempts: 3, // Lock out code after 3 failed guesses
      storeOTP: "hashed", // Single-use hashed OTP in `verification` table
      resendStrategy: "rotate",
      rateLimit: {
        window: 60,
        max: 3,
      },
      sendVerificationOTP: async ({ email, otp, type }) => {
        const purpose =
          type === "sign-in" ? "sign-in" : "double-opt-in";
        const { subject, html, text } = renderAuthOtpEmail({
          otp,
          purpose,
          expiresMinutes: 5,
        });
        const res = await sendTransactionalEmail({
          to: email,
          subject,
          html,
          text,
          emailType: "auth_otp",
          tags: ["auth", "otp", type],
        });
        if (res.status === "deferred_cap") {
          throw new Error(
            "Daily email limit temporarily reached. Please try again shortly."
          );
        }
        if (res.status === "failed") {
          throw new Error(res.message || "Unable to send login code right now.");
        }
      },
    }),

    magicLink({
      expiresIn: 300, // 5 minutes
      storeToken: "hashed", // Single-use hashed token consumed atomically
      rateLimit: {
        window: 60,
        max: 3,
      },
      sendMagicLink: async ({ email, url }) => {
        const { subject, html, text } = renderMagicLinkEmail({
          url,
          expiresMinutes: 5,
        });
        const res = await sendTransactionalEmail({
          to: email,
          subject,
          html,
          text,
          emailType: "auth_magic_link",
          tags: ["auth", "magic-link"],
        });
        if (res.status === "deferred_cap") {
          throw new Error(
            "Daily email limit temporarily reached. Please try again shortly."
          );
        }
        if (res.status === "failed") {
          throw new Error(res.message || "Unable to send sign-in link right now.");
        }
      },
    }),

    nextCookies(),
  ],
});

export async function getServerAuthSession() {
  if (!HAS_POSTGRES) return null;
  await ensureSchema();
  try {
    const hdrs = await headers();
    return await auth.api.getSession({ headers: hdrs });
  } catch {
    return null;
  }
}
