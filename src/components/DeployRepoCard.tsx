"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  Github,
  Loader2,
  LogOut,
} from "lucide-react";
import type { NewsletterProfile } from "@/lib/types";

interface GitHubUser {
  login: string;
  name: string;
  avatarUrl: string;
  email: string | null;
}

interface ProvisionResult {
  repoUrl: string;
  actionsUrl: string;
  fullName: string;
  defaultBranch: string;
  filesCommitted: number;
  secretsSet: string[];
  firstRunTriggered: boolean;
  firstRunNote: string;
}

interface DeployRepoCardProps {
  profile: NewsletterProfile;
  onUpdateEmail?: (email: string) => void;
  onOpenPreview: () => void;
  onBeforeOAuthRedirect: () => void;
  oauthError?: string | null;
  hideEmailField?: boolean;
}

function defaultRepoSlug(profile: NewsletterProfile): string {
  const base = (profile.newsletter_title || `${profile.user.name || "my"}-daily-briefing`)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 44);
  return base || "my-daily-briefing";
}

export function DeployRepoCard({
  profile,
  onUpdateEmail,
  onBeforeOAuthRedirect,
  oauthError,
  hideEmailField = false,
}: DeployRepoCardProps) {
  const [ghLoading, setGhLoading] = useState(true);
  const [ghConfigured, setGhConfigured] = useState(false);
  const [ghUser, setGhUser] = useState<GitHubUser | null>(null);

  const [recipientEmail, setRecipientEmail] = useState(profile.user.email || "");
  const [emailTouched, setEmailTouched] = useState(false);
  const [repoName, setRepoName] = useState(() => defaultRepoSlug(profile));
  const [repoNameTouched, setRepoNameTouched] = useState(false);
  const [isPrivate, setIsPrivate] = useState(true);
  const [geminiApiKey, setGeminiApiKey] = useState("");
  const [resendApiKey, setResendApiKey] = useState("");
  const [resendFrom, setResendFrom] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [triggerFirstRun, setTriggerFirstRun] = useState(true);

  const [provisioning, setProvisioning] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProvisionResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me");
        const data = await res.json();
        if (!cancelled) {
          setGhConfigured(Boolean(data.configured));
          setGhUser(data.authenticated ? data.user : null);
        }
      } catch {
        // ignore
      } finally {
        if (!cancelled) setGhLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!emailTouched || hideEmailField) {
      setRecipientEmail(profile.user.email || "");
    }
  }, [profile.user.email, emailTouched, hideEmailField]);

  useEffect(() => {
    if (!repoNameTouched) {
      setRepoName(defaultRepoSlug(profile));
    }
  }, [profile.newsletter_title, profile.user.name, repoNameTouched]);

  const effectiveEmail = (hideEmailField ? profile.user.email : recipientEmail)
    .trim()
    .toLowerCase();

  const effectiveProfile: NewsletterProfile = {
    ...profile,
    user: {
      ...profile.user,
      email: effectiveEmail || profile.user.email,
    },
  };

  const handleDisconnect = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setGhUser(null);
  };

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (provisioning) return;
    const cleanEmail = effectiveProfile.user.email;
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError("Enter your delivery email above first.");
      return;
    }
    setProvisioning(true);
    setError(null);
    try {
      const res = await fetch("/api/github/provision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profile: effectiveProfile,
          repoName,
          isPrivate,
          geminiApiKey,
          resendApiKey,
          resendFrom: resendFrom.trim() || undefined,
          triggerFirstRun,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || "Failed to create repository");
      }
      setResult(data as ProvisionResult);
      setGeminiApiKey("");
      setResendApiKey("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Provisioning failed");
    } finally {
      setProvisioning(false);
    }
  };

  const handleDownloadZip = async () => {
    if (downloading) return;
    setDownloading(true);
    setError(null);
    try {
      const res = await fetch("/api/github/download-zip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: effectiveProfile, repoName }),
      });
      if (!res.ok) throw new Error("Failed to build ZIP");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${repoName || "my-daily-briefing"}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download failed");
    } finally {
      setDownloading(false);
    }
  };

  const inputClass =
    "h-11 w-full rounded-lg border border-[#D4D4D4] bg-neutral-100/75 px-3.5 text-[16px] sm:text-sm text-[#111111] caret-[#111111] placeholder:text-[#737373] transition-colors focus:border-[#111111] focus:bg-neutral-100 focus:outline-none dark:border-[#333333] dark:bg-neutral-900/75 dark:text-[#FAFAFA] dark:caret-[#FAFAFA] dark:placeholder:text-[#737373] dark:focus:border-white dark:focus:bg-neutral-900";

  if (result) {
    return (
      <div className="animate-step-forward space-y-5 border-t border-[#EFEFEF] pt-6 dark:border-[#222222]">
        <div className="flex items-center gap-3">
          <span className="animate-check-pop inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#D4D4D4] bg-[#E5E5E5] text-[#111111] dark:border-white dark:bg-white dark:text-[#0A0A0A]">
            <Check className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
              Live on GitHub Actions
            </p>
            <h3 className="truncate font-serif text-xl font-bold text-[#111111] dark:text-[#FAFAFA]">
              {result.fullName}
            </h3>
          </div>
        </div>

        <p className="text-sm leading-relaxed text-[#525252] dark:text-[#A3A3A3]">
          {result.firstRunNote}
        </p>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <a
            href={result.actionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-[#111111] bg-white px-6 text-sm font-medium text-[#111111] transition-all hover:bg-[#111111] hover:text-white active:scale-[0.98] dark:border-white dark:bg-[#0A0A0A] dark:text-white dark:hover:bg-white dark:hover:text-[#0A0A0A]"
          >
            <span>Watch first run</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <a
            href={result.repoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-[#E5E5E5] px-5 text-sm font-medium text-[#525252] transition-all hover:border-[#A3A3A3] hover:text-[#111111] active:scale-[0.98] dark:border-[#262626] dark:text-[#A3A3A3] dark:hover:border-[#525252] dark:hover:text-white"
          >
            <Github className="h-4 w-4" />
            <span>View repo</span>
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 border-t border-[#EFEFEF] pt-6 dark:border-[#222222]">
      {oauthError && (
        <p className="text-xs break-words text-[#525252] dark:text-[#D4D4D4]">
          {oauthError === "oauth_not_configured" ? (
            "GitHub OAuth isn't configured yet—download the ZIP below instead."
          ) : (
            <>
              GitHub sign-in didn&apos;t finish (<strong>{oauthError}</strong>). Check callback URL:{" "}
              <code className="font-mono break-all">
                {typeof window !== "undefined"
                  ? `${window.location.origin}/api/auth/github/callback`
                  : "/api/auth/github/callback"}
              </code>
            </>
          )}
        </p>
      )}

      {/* Beat A: Before GitHub connected — zero field clutter, single clear action */}
      {ghLoading ? (
        <div className="flex items-center gap-1.5 py-2">
          <span className="animate-typing-dot h-1.5 w-1.5 rounded-full bg-[#737373]" />
          <span
            className="animate-typing-dot h-1.5 w-1.5 rounded-full bg-[#737373]"
            style={{ animationDelay: "150ms" }}
          />
          <span
            className="animate-typing-dot h-1.5 w-1.5 rounded-full bg-[#737373]"
            style={{ animationDelay: "300ms" }}
          />
        </div>
      ) : !ghUser ? (
        <div className="space-y-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={() => {
                onBeforeOAuthRedirect();
                window.location.assign("/api/auth/github");
              }}
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full border border-[#111111] bg-white px-6 text-sm font-medium text-[#111111] transition-all hover:bg-[#111111] hover:text-white active:scale-[0.98] active:bg-[#111111] active:text-white dark:border-white dark:bg-[#0A0A0A] dark:text-white dark:hover:bg-white dark:hover:text-[#0A0A0A] dark:active:bg-white dark:active:text-[#0A0A0A]"
            >
              <Github className="h-4 w-4" />
              <span>Continue with GitHub</span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={downloading}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-[#E5E5E5] px-4 text-xs font-medium text-[#737373] transition-all hover:border-[#A3A3A3] hover:text-[#111111] active:scale-[0.97] dark:border-[#262626] dark:text-[#A3A3A3] dark:hover:border-[#525252] dark:hover:text-white"
            >
              {downloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>Download ZIP</span>
            </button>
          </div>
          {!ghConfigured && (
            <p className="text-[11px] text-[#737373] dark:text-[#A3A3A3]">
              Or export as ZIP to upload manually.
            </p>
          )}
        </div>
      ) : (
        /* Beat B: GitHub Connected — ONLY the 2 free keys + Launch button; Advanced tucked away */
        <form onSubmit={handleProvision} className="animate-step-forward space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#E5E5E5] px-3 py-1 dark:border-[#262626]">
              {ghUser.avatarUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={ghUser.avatarUrl}
                  alt={ghUser.login}
                  className="h-4 w-4 rounded-full grayscale"
                />
              )}
              <span className="text-xs font-medium text-[#111111] dark:text-[#FAFAFA]">
                @{ghUser.login}
              </span>
              <button
                type="button"
                onClick={handleDisconnect}
                className="ml-0.5 text-[#737373] transition-colors hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
                title="Disconnect GitHub"
              >
                <LogOut className="h-3 w-3" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex items-center gap-1 text-xs text-[#737373] transition-colors hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
            >
              <span>Options</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-150 ${
                  showAdvanced ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>

          {!hideEmailField && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
                Email
              </label>
              <input
                type="email"
                required
                value={recipientEmail}
                onChange={(e) => {
                  setEmailTouched(true);
                  setRecipientEmail(e.target.value);
                  onUpdateEmail?.(e.target.value);
                }}
                placeholder="you@example.com"
                className={inputClass}
              />
            </div>
          )}

          {/* Two Free API Keys */}
          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#525252] dark:text-[#A3A3A3]">
                  <span>Gemini key</span>
                  {geminiApiKey.trim().length > 10 && (
                    <Check className="animate-check-pop h-3 w-3 text-[#111111] dark:text-white" />
                  )}
                </label>
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-[#737373] underline underline-offset-2 hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
                >
                  <span>Get free</span>
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </div>
              <input
                type="password"
                value={geminiApiKey}
                onChange={(e) => setGeminiApiKey(e.target.value)}
                placeholder="AIza..."
                autoComplete="off"
                className={`${inputClass} font-mono text-xs`}
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#525252] dark:text-[#A3A3A3]">
                  <span>Resend key</span>
                  {resendApiKey.trim().length > 6 && (
                    <Check className="animate-check-pop h-3 w-3 text-[#111111] dark:text-white" />
                  )}
                </label>
                <a
                  href="https://resend.com/api-keys"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-[#737373] underline underline-offset-2 hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
                >
                  <span>Get free</span>
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </div>
              <input
                type="password"
                value={resendApiKey}
                onChange={(e) => setResendApiKey(e.target.value)}
                placeholder="re_..."
                autoComplete="off"
                className={`${inputClass} font-mono text-xs`}
              />
            </div>
          </div>

          <p className="text-[11px] text-[#737373] dark:text-[#A3A3A3]">
            Sealed straight into GitHub Secrets. Use{" "}
            <span className="font-medium text-[#525252] dark:text-[#D4D4D4]">
              {effectiveEmail || "your email"}
            </span>{" "}
            on Resend so no custom domain is needed.
          </p>

          {/* Progressive Disclosure: Advanced Repo Options */}
          {showAdvanced && (
            <div className="animate-step-forward space-y-3 border-t border-[#EFEFEF] pt-3.5 dark:border-[#222222]">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
                    Repo name
                  </label>
                  <input
                    type="text"
                    required
                    value={repoName}
                    onChange={(e) => {
                      setRepoNameTouched(true);
                      setRepoName(e.target.value);
                    }}
                    placeholder="my-daily-briefing"
                    className={`${inputClass} font-mono text-xs`}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
                    Custom sender (optional)
                  </label>
                  <input
                    type="text"
                    value={resendFrom}
                    onChange={(e) => setResendFrom(e.target.value)}
                    placeholder="Briefing <hi@yourdomain.com>"
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 text-xs text-[#525252] dark:text-[#A3A3A3]">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={isPrivate}
                    onChange={(e) => setIsPrivate(e.target.checked)}
                    className="h-4 w-4 rounded accent-[#111111] dark:accent-white"
                  />
                  <span>Private repo</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={triggerFirstRun}
                    onChange={(e) => setTriggerFirstRun(e.target.checked)}
                    className="h-4 w-4 rounded accent-[#111111] dark:accent-white"
                  />
                  <span>Send first briefing now</span>
                </label>
              </div>
            </div>
          )}

          {error && (
            <p className="text-xs font-medium text-[#111111] dark:text-[#FAFAFA]">
              {error}
            </p>
          )}

          <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:items-center">
            <button
              type="submit"
              disabled={provisioning}
              className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full border border-[#111111] bg-white px-6 text-sm font-medium text-[#111111] transition-all hover:bg-[#111111] hover:text-white active:scale-[0.98] active:bg-[#111111] active:text-white disabled:cursor-not-allowed disabled:opacity-40 dark:border-white dark:bg-[#0A0A0A] dark:text-white dark:hover:bg-white dark:hover:text-[#0A0A0A] dark:active:bg-white dark:active:text-[#0A0A0A]"
            >
              {provisioning ? (
                <>
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  <span>Launching...</span>
                </>
              ) : (
                <>
                  <span>Launch briefing</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={downloading}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-[#E5E5E5] px-4 text-xs font-medium text-[#737373] transition-all hover:border-[#A3A3A3] hover:text-[#111111] active:scale-[0.97] dark:border-[#262626] dark:text-[#A3A3A3] dark:hover:border-[#525252] dark:hover:text-white"
            >
              {downloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>ZIP</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
