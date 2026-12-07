"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, KeyRound, Loader2, Mail } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import type { NewsletterProfile } from "@/lib/types";

interface PasswordlessAuthCardProps {
  /** Optional draft profile from Onboarding Step 6 to save as pending double opt-in */
  profile?: NewsletterProfile;
  /** Pre-filled email (e.g. from Step 6 input) */
  initialEmail?: string;
  /** Hide email input when parent already renders it */
  hideEmailField?: boolean;
  /** Where to redirect after successful sign-in / double opt-in confirmation */
  redirectTo?: string;
  /** Mode label */
  mode?: "subscribe" | "login";
}

export function PasswordlessAuthCard({
  profile,
  initialEmail = "",
  hideEmailField = false,
  redirectTo = "/dashboard",
  mode = "subscribe",
}: PasswordlessAuthCardProps) {
  const router = useRouter();
  const [emailInput, setEmailInput] = useState(initialEmail);
  const [method, setMethod] = useState<"otp" | "magic-link">("otp");
  const [stage, setStage] = useState<"request" | "verify-otp" | "magic-sent" | "done">(
    "request"
  );
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const effectiveEmail = (hideEmailField ? profile?.user?.email || initialEmail : emailInput)
    .trim()
    .toLowerCase();

  const inputClass =
    "h-11 w-full rounded-lg border border-[#D4D4D4] bg-neutral-100/75 px-3.5 text-[16px] sm:text-sm text-[#111111] caret-[#111111] placeholder:text-[#737373] transition-colors focus:border-[#111111] focus:bg-neutral-100 focus:outline-none dark:border-[#333333] dark:bg-neutral-900/75 dark:text-[#FAFAFA] dark:caret-[#FAFAFA] dark:placeholder:text-[#737373] dark:focus:border-white dark:focus:bg-neutral-900";

  const handleSendCodeOrLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!effectiveEmail || !effectiveEmail.includes("@")) {
      setError("Enter a valid email address first.");
      return;
    }

    setBusy(true);
    setError(null);
    setInfo(null);

    try {
      // If onboarding with a profile, save as `pending` (double opt-in required before any newsletter sends!)
      if (mode === "subscribe" && profile) {
        const subRes = await fetch("/api/subscribers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            profile: {
              ...profile,
              user: { ...profile.user, email: effectiveEmail },
            },
          }),
        });
        const subData = await subRes.json();
        if (!subRes.ok) {
          throw new Error(subData.error || "Could not save your preferences.");
        }
        // Already logged in & verified for this exact email -> jump straight to dashboard!
        if (subData.confirmedImmediately) {
          setStage("done");
          router.push(redirectTo);
          return;
        }
      }

      if (method === "otp") {
        const { error: otpErr } = await authClient.emailOtp.sendVerificationOtp({
          email: effectiveEmail,
          type: "sign-in",
        });
        if (otpErr) {
          throw new Error(otpErr.message || "Could not send 6-digit code.");
        }
        setStage("verify-otp");
        setInfo(`We sent a single-use 6-digit code to ${effectiveEmail}. It expires in 5 minutes.`);
      } else {
        const { error: mlErr } = await authClient.signIn.magicLink({
          email: effectiveEmail,
          name: profile?.user?.name || effectiveEmail.split("@")[0],
          callbackURL: redirectTo,
        });
        if (mlErr) {
          throw new Error(mlErr.message || "Could not send magic link.");
        }
        setStage("magic-sent");
        setInfo(`We emailed a single-use sign-in link to ${effectiveEmail}. It expires in 5 minutes.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const cleanOtp = otp.replace(/\s+/g, "");
    if (cleanOtp.length !== 6) {
      setError("Enter the full 6-digit code from your email.");
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const { error: verifyErr } = await authClient.signIn.emailOtp({
        email: effectiveEmail,
        otp: cleanOtp,
      });
      if (verifyErr) {
        throw new Error(verifyErr.message || "Invalid or expired code.");
      }

      // Ensure subscriber profile is synced to the newly verified session
      if (mode === "subscribe" && profile) {
        await fetch("/api/me", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            profile_json: {
              ...profile,
              user: { ...profile.user, email: effectiveEmail },
            },
          }),
        });
      }

      setStage("done");
      router.push(redirectTo);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Code verification failed.");
    } finally {
      setBusy(false);
    }
  };

  if (stage === "done") {
    return (
      <div className="animate-step-forward flex items-center gap-3 border-t border-[#EFEFEF] pt-6 dark:border-[#222222]">
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#111111] text-white dark:bg-white dark:text-[#0A0A0A]">
          <Check className="h-4 w-4" />
        </span>
        <div>
          <p className="text-sm font-medium text-[#111111] dark:text-[#FAFAFA]">
            Email confirmed — opening your dashboard...
          </p>
          <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
            Your daily briefing is active. No passwords or external accounts needed.
          </p>
        </div>
      </div>
    );
  }

  if (stage === "magic-sent") {
    return (
      <div className="animate-step-forward space-y-4 border-t border-[#EFEFEF] pt-6 dark:border-[#222222]">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#D4D4D4] text-[#111111] dark:border-[#333333] dark:text-[#FAFAFA]">
            <Mail className="h-4 w-4" />
          </span>
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
              Check your inbox to confirm
            </h3>
            <p className="text-xs leading-relaxed text-[#525252] dark:text-[#A3A3A3]">
              {info} No newsletter will be sent until you click the link.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setStage("request");
            setInfo(null);
            setError(null);
          }}
          className="text-xs font-medium text-[#737373] underline underline-offset-2 hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
        >
          Use a 6-digit code or different email instead
        </button>
      </div>
    );
  }

  if (stage === "verify-otp") {
    return (
      <form
        onSubmit={handleVerifyOtp}
        className="animate-step-forward space-y-4 border-t border-[#EFEFEF] pt-6 dark:border-[#222222]"
      >
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
            Enter your 6-digit confirmation code
          </h3>
          {info && (
            <p className="text-xs leading-relaxed text-[#525252] dark:text-[#A3A3A3]">
              {info}
            </p>
          )}
        </div>

        <input
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={otp}
          onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
          placeholder="000000"
          className={`${inputClass} text-center font-mono text-lg tracking-[0.35em]`}
        />

        {error && (
          <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>
        )}

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <button
            type="submit"
            disabled={busy || otp.length !== 6}
            className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-[#111111] px-6 text-sm font-medium text-white transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-40 dark:bg-white dark:text-[#0A0A0A]"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Check className="h-4 w-4" />
            )}
            <span>{mode === "subscribe" ? "Confirm & Activate Briefing" : "Verify & Sign In"}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setStage("request");
              setOtp("");
              setError(null);
            }}
            className="inline-flex h-11 items-center justify-center rounded-full border border-[#E5E5E5] px-4 text-xs font-medium text-[#737373] transition-colors hover:border-[#A3A3A3] hover:text-[#111111] dark:border-[#262626] dark:text-[#A3A3A3] dark:hover:text-white"
          >
            Resend / Change
          </button>
        </div>
      </form>
    );
  }

  return (
    <form
      onSubmit={handleSendCodeOrLink}
      className="space-y-4 border-t border-[#EFEFEF] pt-6 dark:border-[#222222]"
    >
      {!hideEmailField && (
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
            Email
          </label>
          <input
            type="email"
            required
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="you@example.com"
            className={inputClass}
          />
        </div>
      )}

      {/* Passwordless method picker */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setMethod("otp")}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all ${
            method === "otp"
              ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
              : "border-[#E5E5E5] text-[#525252] hover:border-[#A3A3A3] dark:border-[#262626] dark:text-[#A3A3A3]"
          }`}
        >
          <KeyRound className="h-3 w-3" />
          <span>6-digit email code</span>
        </button>
        <button
          type="button"
          onClick={() => setMethod("magic-link")}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all ${
            method === "magic-link"
              ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
              : "border-[#E5E5E5] text-[#525252] hover:border-[#A3A3A3] dark:border-[#262626] dark:text-[#A3A3A3]"
          }`}
        >
          <Mail className="h-3 w-3" />
          <span>Magic link</span>
        </button>
      </div>

      <p className="text-[11px] leading-relaxed text-[#737373] dark:text-[#A3A3A3]">
        {mode === "subscribe"
          ? "No passwords, GitHub, or API keys needed. Confirming your email activates your daily briefing and lets you return to your dashboard anytime."
          : "Passwordless sign-in. We'll email you a single-use code or link that expires in 5 minutes."}
      </p>

      {error && (
        <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#111111] px-6 text-sm font-medium text-white transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-40 dark:bg-white dark:text-[#0A0A0A]"
      >
        {busy ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Sending...</span>
          </>
        ) : (
          <>
            <span>
              {mode === "subscribe"
                ? method === "otp"
                  ? "Send confirmation code"
                  : "Send confirmation link"
                : method === "otp"
                  ? "Email sign-in code"
                  : "Email magic link"}
            </span>
            <ArrowRight className="h-4 w-4" />
          </>
        )}
      </button>
    </form>
  );
}
