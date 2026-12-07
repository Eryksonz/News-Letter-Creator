"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, KeyRound, Loader2, Mail, RotateCcw } from "lucide-react";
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

  const sendOtpOrMagicLink = async (overrideMethod?: "otp" | "magic-link") => {
    const activeMethod = overrideMethod ?? method;
    if (busy) return;
    if (!effectiveEmail || !effectiveEmail.includes("@")) {
      setError("Enter a valid email address first.");
      return;
    }

    setBusy(true);
    setError(null);
    setInfo(null);

    try {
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
        if (subData.confirmedImmediately) {
          setStage("done");
          router.push(redirectTo);
          return;
        }
      }

      if (activeMethod === "otp") {
        const { error: otpErr } = await authClient.emailOtp.sendVerificationOtp({
          email: effectiveEmail,
          type: "sign-in",
        });
        if (otpErr) {
          throw new Error(otpErr.message || "Could not send 6-digit code.");
        }
        setStage("verify-otp");
        setInfo(`Sent to ${effectiveEmail}`);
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
        setInfo(effectiveEmail);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const handleSendCodeOrLink = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendOtpOrMagicLink();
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

  const wrapperClass =
    mode === "subscribe"
      ? "space-y-4 border-t border-[#EFEFEF] pt-6 dark:border-[#222222]"
      : "space-y-5";

  if (stage === "done") {
    return (
      <div className={`animate-step-forward ${wrapperClass}`}>
        <div className="flex items-center gap-3 rounded-xl border border-[#EAEAEA] bg-[#FAFAFA] p-4 dark:border-[#242424] dark:bg-[#141414]">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#111111] text-white dark:bg-white dark:text-[#0A0A0A]">
            <Check className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-medium text-[#111111] dark:text-[#FAFAFA]">
              Email confirmed — opening your dashboard...
            </p>
            <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
              Your daily briefing is active.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (stage === "magic-sent") {
    return (
      <div className={`animate-step-forward ${wrapperClass}`}>
        <div className="space-y-4 rounded-xl border border-[#EAEAEA] bg-[#FAFAFA] p-5 dark:border-[#242424] dark:bg-[#141414]">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#D4D4D4] bg-white text-[#111111] dark:border-[#333333] dark:bg-[#0A0A0A] dark:text-[#FAFAFA]">
              <Mail className="h-4 w-4" />
            </span>
            <div className="min-w-0 space-y-1">
              <h3 className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
                Check your inbox
              </h3>
              <p className="text-xs leading-relaxed text-[#525252] dark:text-[#A3A3A3]">
                We sent a single-use sign-in link to{" "}
                <span className="font-medium text-[#111111] dark:text-[#FAFAFA]">
                  {info}
                </span>
                . It expires in 5 minutes.
                {mode === "subscribe"
                  ? " No newsletter will be sent until you click to confirm."
                  : ""}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
            <button
              type="button"
              onClick={() => sendOtpOrMagicLink("magic-link")}
              disabled={busy}
              className="inline-flex items-center gap-1.5 font-medium text-[#111111] transition-opacity hover:opacity-75 disabled:opacity-40 dark:text-[#FAFAFA]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Resend link</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMethod("otp");
                setStage("request");
                setInfo(null);
                setError(null);
              }}
              className="text-[#737373] transition-colors hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
            >
              Use a 6-digit code instead
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (stage === "verify-otp") {
    return (
      <form onSubmit={handleVerifyOtp} className={`animate-step-forward ${wrapperClass}`}>
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
              Enter your 6-digit code
            </h3>
            <span className="font-mono text-[11px] text-[#737373] dark:text-[#A3A3A3]">
              Expires in 5 min
            </span>
          </div>
          {info && (
            <p className="text-xs text-[#525252] dark:text-[#A3A3A3]">
              {info} · Single-use verification code
            </p>
          )}
        </div>

        <input
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          maxLength={6}
          value={otp}
          onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
          placeholder="000000"
          className={`${inputClass} h-12 text-center font-mono text-xl font-semibold tracking-[0.4em] tabular-nums`}
        />

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50/70 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <button
            type="submit"
            disabled={busy || otp.length !== 6}
            className="inline-flex h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#111111] px-6 text-sm font-medium text-white transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-40 dark:bg-white dark:text-[#0A0A0A]"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
            ) : (
              <Check className="h-4 w-4 shrink-0" />
            )}
            <span>
              {mode === "subscribe" ? "Confirm & activate briefing" : "Verify & sign in"}
            </span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setStage("request");
              setOtp("");
              setError(null);
            }}
            className="inline-flex h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-[#E5E5E5] px-4 text-xs font-medium text-[#737373] transition-colors hover:border-[#A3A3A3] hover:text-[#111111] dark:border-[#262626] dark:text-[#A3A3A3] dark:hover:text-white"
          >
            Back
          </button>
        </div>

        <div className="flex items-center justify-between text-xs text-[#737373] dark:text-[#8E8E8E]">
          <span>Didn&apos;t see it? Check spam or resend.</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => sendOtpOrMagicLink("otp")}
            className="shrink-0 whitespace-nowrap font-medium text-[#111111] underline underline-offset-2 transition-opacity hover:opacity-75 disabled:opacity-40 dark:text-[#FAFAFA]"
          >
            Resend code
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={handleSendCodeOrLink} className={wrapperClass}>
      {!hideEmailField && (
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
            Email address
          </label>
          <input
            type="email"
            required
            autoComplete="email"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="you@example.com"
            className={inputClass}
          />
        </div>
      )}

      {/* Refined segmented passwordless selector */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
          Sign-in method
        </span>
        <div
          role="tablist"
          aria-label="Passwordless sign-in method"
          className="inline-flex rounded-full bg-[#F4F4F4] p-0.5 dark:bg-[#171717]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={method === "otp"}
            onClick={() => setMethod("otp")}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-all ${
              method === "otp"
                ? "bg-white text-[#111111] shadow-xs dark:bg-white dark:text-[#0A0A0A]"
                : "text-[#737373] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
            }`}
          >
            <KeyRound className="h-3 w-3 shrink-0" />
            <span>6-digit code</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={method === "magic-link"}
            onClick={() => setMethod("magic-link")}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-all ${
              method === "magic-link"
                ? "bg-white text-[#111111] shadow-xs dark:bg-white dark:text-[#0A0A0A]"
                : "text-[#737373] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
            }`}
          >
            <Mail className="h-3 w-3 shrink-0" />
            <span>Magic link</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50/70 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={busy}
        className="flex h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#111111] px-6 text-sm font-medium text-white transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-40 dark:bg-white dark:text-[#0A0A0A]"
      >
        {busy ? (
          <>
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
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
            <ArrowRight className="h-4 w-4 shrink-0" />
          </>
        )}
      </button>

      <p className="text-[11px] leading-relaxed text-[#737373] dark:text-[#8E8E8E]">
        {mode === "subscribe"
          ? "Passwordless double opt-in. No newsletter is sent until you confirm your email, and you can edit or pause anytime from your dashboard."
          : "Single-use code or link expires in 5 minutes. No password required."}
      </p>
    </form>
  );
}
