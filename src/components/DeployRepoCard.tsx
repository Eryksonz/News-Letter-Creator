"use client";

import { useEffect, useState } from "react";
import {
  Check,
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
      setError("Enter a valid email address above.");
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
    "h-11 w-full rounded-lg border border-[#D4D4D4] bg-neutral-100/75 px-3.5 text-[16px] sm:text-sm text-[#111111] caret-[#111111] placeholder:text-[#737373] focus:border-[#111111] focus:bg-neutral-100 focus:outline-none dark:border-[#333333] dark:bg-neutral-900/75 dark:text-[#FAFAFA] dark:caret-[#FAFAFA] dark:placeholder:text-[#737373] dark:focus:border-[#FAFAFA] dark:focus:bg-neutral-900";

  if (result) {
    return (
      <div className="space-y-5 border-t border-[#EFEFEF] pt-6 dark:border-[#222222]">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#111111] text-white dark:bg-[#FAFAFA] dark:text-[#0A0A0A]">
            <Check className="h-3.5 w-3.5" />
          </span>
          <h3 className="font-serif text-xl font-bold break-all text-[#111111] dark:text-[#FAFAFA]">
            {result.fullName}
          </h3>
        </div>
        <p className="text-sm leading-relaxed text-[#525252] dark:text-[#A3A3A3]">
          {result.firstRunNote}
        </p>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <a
            href={result.actionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-[#111111] px-5 text-sm font-medium text-white transition-colors hover:bg-[#262626] dark:bg-[#FAFAFA] dark:text-[#0A0A0A] dark:hover:bg-[#E5E5E5]"
          >
            <span>Open GitHub Actions</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <a
            href={result.repoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-[#D4D4D4] px-5 text-sm font-medium text-[#111111] transition-colors hover:border-[#111111] dark:border-[#333333] dark:text-[#FAFAFA] dark:hover:border-[#FAFAFA]"
          >
            <Github className="h-4 w-4" />
            <span>View Repo</span>
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 border-t border-[#EFEFEF] pt-6 dark:border-[#222222]">
      {oauthError && (
        <p className="text-xs break-words text-[#525252] dark:text-[#D4D4D4]">
          {oauthError === "oauth_not_configured" ? (
            "GitHub sign-in isn't configured on this environment yet. Use Download ZIP below."
          ) : (
            <>
              GitHub sign-in failed (<strong>{oauthError}</strong>). Check callback URL:{" "}
              <code className="font-mono break-all">
                {typeof window !== "undefined"
                  ? `${window.location.origin}/api/auth/github/callback`
                  : "/api/auth/github/callback"}
              </code>
            </>
          )}
        </p>
      )}

      {/* Connect GitHub */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium text-[#111111] dark:text-[#FAFAFA]">
            GitHub account
          </p>
          <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
            Hosts your private automated newsletter at $0/mo.
          </p>
        </div>

        {ghLoading ? (
          <Loader2 className="h-4 w-4 animate-spin text-[#737373]" />
        ) : ghUser ? (
          <div className="inline-flex items-center justify-between gap-2.5 rounded-full border border-[#E5E5E5] px-3.5 py-1.5 dark:border-[#2E2E2E] sm:justify-start">
            <div className="flex items-center gap-2">
              {ghUser.avatarUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={ghUser.avatarUrl}
                  alt={ghUser.login}
                  className="h-5 w-5 rounded-full grayscale"
                />
              )}
              <span className="text-xs font-medium text-[#111111] dark:text-[#FAFAFA]">
                @{ghUser.login}
              </span>
            </div>
            <button
              type="button"
              onClick={handleDisconnect}
              className="text-[#737373] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
              title="Disconnect GitHub"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              onBeforeOAuthRedirect();
              window.location.assign("/api/auth/github");
            }}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[#111111] px-4 text-xs font-medium text-white transition-colors hover:bg-[#262626] dark:bg-[#FAFAFA] dark:text-[#0A0A0A] dark:hover:bg-[#E5E5E5] sm:w-auto"
          >
            <Github className="h-4 w-4" />
            <span>Sign in with GitHub</span>
          </button>
        )}
      </div>

      {!ghLoading && !ghConfigured && !ghUser && (
        <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
          Or use Download ZIP below to upload manually.
        </p>
      )}

      {/* Repo & Keys Form — directly on canvas, zero nested boxes */}
      <form onSubmit={handleProvision} className="space-y-4">
        {!hideEmailField && (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#525252] dark:text-[#A3A3A3]">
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

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-xs font-medium text-[#525252] dark:text-[#A3A3A3]">
              Repository name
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
          <div className="flex items-center sm:items-end sm:pb-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#525252] dark:text-[#A3A3A3]">
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(e) => setIsPrivate(e.target.checked)}
                className="h-4 w-4 rounded accent-[#111111] dark:accent-[#FAFAFA]"
              />
              <span>Private repo</span>
            </label>
          </div>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-[#525252] dark:text-[#A3A3A3]">
                Gemini key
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
              <label className="text-xs font-medium text-[#525252] dark:text-[#A3A3A3]">
                Resend key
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
          Encrypted directly into your GitHub Secrets and discarded. Sign up for Resend with{" "}
          <span className="font-medium text-[#525252] dark:text-[#D4D4D4]">
            {effectiveEmail || "your email"}
          </span>{" "}
          to send without a custom domain.
        </p>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#525252] dark:text-[#A3A3A3]">
            <input
              type="checkbox"
              checked={triggerFirstRun}
              onChange={(e) => setTriggerFirstRun(e.target.checked)}
              className="h-4 w-4 rounded accent-[#111111] dark:accent-[#FAFAFA]"
            />
            <span>Send first briefing now</span>
          </label>

          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="text-xs text-[#737373] underline-offset-2 hover:text-[#111111] hover:underline dark:text-[#A3A3A3] dark:hover:text-white"
          >
            {showAdvanced ? "Hide sender" : "Custom sender domain"}
          </button>
        </div>

        {showAdvanced && (
          <input
            type="text"
            value={resendFrom}
            onChange={(e) => setResendFrom(e.target.value)}
            placeholder="Daily Briefing <briefing@yourdomain.com>"
            className={inputClass}
          />
        )}

        {error && (
          <p className="text-xs font-medium text-[#111111] dark:text-[#FAFAFA]">
            {error}
          </p>
        )}

        <div className="flex flex-col gap-2.5 pt-2 sm:flex-row sm:items-center">
          <button
            type="submit"
            disabled={!ghUser || provisioning}
            className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-[#111111] px-5 text-sm font-medium text-white transition-colors hover:bg-[#262626] disabled:cursor-not-allowed disabled:opacity-35 dark:bg-[#FAFAFA] dark:text-[#0A0A0A] dark:hover:bg-[#E5E5E5]"
          >
            {provisioning ? (
              <>
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                <span>Creating repo...</span>
              </>
            ) : ghUser ? (
              <span className="truncate">
                Create {ghUser.login}/{repoName || "my-daily-briefing"}
              </span>
            ) : (
              <span>Sign in with GitHub first</span>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadZip}
            disabled={downloading}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-[#D4D4D4] px-4 text-xs font-medium text-[#525252] transition-colors hover:border-[#111111] hover:text-[#111111] dark:border-[#333333] dark:text-[#A3A3A3] dark:hover:border-[#FAFAFA] dark:hover:text-white"
          >
            {downloading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>Download ZIP</span>
          </button>
        </div>
      </form>
    </div>
  );
}
