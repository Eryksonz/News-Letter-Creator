"use client";

import { useEffect, useState } from "react";
import {
  Check,
  Download,
  ExternalLink,
  Github,
  Loader2,
  Lock,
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
      setError("Enter a valid delivery email address above before creating your repository.");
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
        throw new Error(data.error || "Failed to create GitHub repository");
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
      if (!res.ok) throw new Error("Failed to build ZIP archive");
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
      setError(err instanceof Error ? err.message : "ZIP download failed");
    } finally {
      setDownloading(false);
    }
  };

  const inputClass =
    "h-10 w-full rounded-md border border-[#D4D4D4] bg-neutral-100/75 px-3 text-[16px] sm:text-sm text-[#111111] caret-[#111111] placeholder:text-[#737373] focus:border-[#111111] focus:bg-neutral-100 focus:outline-none dark:border-[#333333] dark:bg-neutral-900/75 dark:text-[#FAFAFA] dark:caret-[#FAFAFA] dark:placeholder:text-[#737373] dark:focus:border-[#FAFAFA] dark:focus:bg-neutral-900";

  if (result) {
    return (
      <section className="rounded-lg border border-[#111111] bg-[#FAFAFA] p-5 dark:border-[#FAFAFA] dark:bg-[#141414]">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#111111] text-white dark:bg-[#FAFAFA] dark:text-[#0A0A0A]">
            <Check className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0 flex-1 space-y-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3]">
                Briefing Live
              </p>
              <h3 className="mt-0.5 break-all font-serif text-xl font-bold text-[#111111] dark:text-[#FAFAFA]">
                {result.fullName}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#404040] dark:text-[#D4D4D4]">
                {result.firstRunNote}
              </p>
            </div>

            <div className="space-y-1 rounded-md border border-[#E5E5E5] bg-white p-3.5 text-xs text-[#525252] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#A3A3A3] break-words">
              <div>
                <strong className="text-[#111111] dark:text-[#FAFAFA]">Repository:</strong>{" "}
                <span className="tabular-nums">{result.filesCommitted}</span> files committed on{" "}
                <code className="font-mono">{result.defaultBranch}</code>
              </div>
              <div>
                <strong className="text-[#111111] dark:text-[#FAFAFA]">Encrypted Secrets:</strong>{" "}
                {result.secretsSet.length > 0
                  ? result.secretsSet.join(", ")
                  : "None yet (add them in Settings → Secrets → Actions)"}
              </div>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <a
                href={result.actionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-md bg-[#111111] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#262626] dark:bg-[#FAFAFA] dark:text-[#0A0A0A] dark:hover:bg-[#E5E5E5] sm:w-auto"
              >
                <span>Open GitHub Actions</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <a
                href={result.repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-md border border-[#D4D4D4] bg-white px-4 text-xs font-semibold text-[#111111] transition-colors hover:border-[#111111] hover:bg-[#FAFAFA] dark:border-[#404040] dark:bg-[#0A0A0A] dark:text-[#FAFAFA] dark:hover:border-[#FAFAFA] sm:w-auto"
              >
                <Github className="h-3.5 w-3.5" />
                <span>View Repository</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-5 rounded-lg border border-[#E5E5E5] bg-white p-4 sm:p-6 dark:border-[#262626] dark:bg-[#111111]">
      {/* Security & Architecture Note */}
      <div className="flex items-start gap-2.5 rounded-md border border-[#EFEFEF] bg-[#FAFAFA] px-3.5 py-2.5 text-xs text-[#525252] dark:border-[#222222] dark:bg-[#161616] dark:text-[#A3A3A3]">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#111111] dark:text-[#FAFAFA]" />
        <p className="leading-relaxed">
          Your newsletter runs privately on <strong className="font-medium text-[#111111] dark:text-[#FAFAFA]">your own GitHub account</strong> at $0/month. API keys are sealed with GitHub&apos;s public key directly into your repo&apos;s Actions Secrets and never stored on our server.
        </p>
      </div>

      {oauthError && (
        <div className="rounded-md border border-[#D4D4D4] bg-[#F7F7F7] px-3.5 py-2.5 text-xs break-words text-[#262626] dark:border-[#404040] dark:bg-[#171717] dark:text-[#D4D4D4]">
          {oauthError === "oauth_not_configured" ? (
            "GitHub OAuth is not configured on this environment yet. Use Download ZIP below to export your full repository."
          ) : (
            <>
              GitHub sign-in did not complete (<strong>{oauthError}</strong>). Ensure your GitHub OAuth App callback URL matches{" "}
              <code className="font-mono break-all">
                {typeof window !== "undefined"
                  ? `${window.location.origin}/api/auth/github/callback`
                  : "/api/auth/github/callback"}
              </code>
              .
            </>
          )}
        </div>
      )}

      {/* Part 1: Connect GitHub */}
      <div className="flex flex-col gap-3 border-b border-[#EFEFEF] pb-5 dark:border-[#222222] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
            1. Connect GitHub
          </h3>
          <p className="mt-0.5 text-xs text-[#737373] dark:text-[#A3A3A3]">
            Creates a private repository with the automated daily workflow.
          </p>
        </div>

        {ghLoading ? (
          <Loader2 className="h-4 w-4 animate-spin text-[#737373]" />
        ) : ghUser ? (
          <div className="inline-flex items-center justify-between gap-2.5 rounded-md border border-[#E5E5E5] bg-[#FAFAFA] px-3 py-1.5 dark:border-[#2E2E2E] dark:bg-[#181818] sm:justify-start">
            <div className="flex items-center gap-2">
              {ghUser.avatarUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={ghUser.avatarUrl}
                  alt={ghUser.login}
                  className="h-5 w-5 rounded-full grayscale"
                />
              )}
              <span className="text-xs font-semibold text-[#111111] dark:text-[#FAFAFA]">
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
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#111111] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#262626] dark:bg-[#FAFAFA] dark:text-[#0A0A0A] dark:hover:bg-[#E5E5E5] sm:w-auto"
          >
            <Github className="h-4 w-4" />
            <span>Sign in with GitHub</span>
          </button>
        )}
      </div>

      {!ghLoading && !ghConfigured && !ghUser && (
        <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
          Add <code className="font-mono">GITHUB_CLIENT_ID</code> and{" "}
          <code className="font-mono">GITHUB_CLIENT_SECRET</code> to enable 1-click creation, or use Download ZIP below.
        </p>
      )}

      {/* Part 2: Repo Settings & Free API Keys */}
      <form onSubmit={handleProvision} className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
            2. Repository &amp; Free API Keys
          </h3>
          <p className="mt-0.5 text-xs text-[#737373] dark:text-[#A3A3A3]">
            Both Gemini and Resend offer generous free tiers—no credit card required.
          </p>
        </div>

        <div className="space-y-3.5">
          {!hideEmailField && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#111111] dark:text-[#E5E5E5]">
                Recipient Email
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
              <label className="mb-1.5 block text-xs font-medium text-[#111111] dark:text-[#E5E5E5]">
                Repository Name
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
            <div className="flex items-center sm:items-end sm:pb-2.5">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#404040] dark:text-[#D4D4D4]">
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

          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
              <label className="text-xs font-medium text-[#111111] dark:text-[#E5E5E5]">
                Gemini API Key
              </label>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-[#525252] underline underline-offset-2 hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
              >
                <span>Get free key at Google AI Studio</span>
                <ExternalLink className="h-3 w-3" />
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
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
              <label className="text-xs font-medium text-[#111111] dark:text-[#E5E5E5]">
                Resend API Key
              </label>
              <a
                href="https://resend.com/api-keys"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-[#525252] underline underline-offset-2 hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
              >
                <span>Get free key at Resend</span>
                <ExternalLink className="h-3 w-3" />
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
            <p className="mt-1.5 text-[11px] leading-relaxed text-[#737373] dark:text-[#A3A3A3] break-words">
              Sign up for Resend with the same email ({effectiveEmail || "your email"}) so{" "}
              <code className="font-mono">onboarding@resend.dev</code> delivers without a custom domain.
            </p>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="text-xs font-medium text-[#737373] underline-offset-2 hover:text-[#111111] hover:underline dark:text-[#A3A3A3] dark:hover:text-white"
            >
              {showAdvanced ? "Hide custom sender domain" : "Optional: custom Resend sender domain"}
            </button>
            {showAdvanced && (
              <input
                type="text"
                value={resendFrom}
                onChange={(e) => setResendFrom(e.target.value)}
                placeholder="Daily Briefing <briefing@yourdomain.com>"
                className={`${inputClass} mt-2`}
              />
            )}
          </div>

          <label className="inline-flex cursor-pointer items-start gap-2 pt-0.5 text-xs text-[#404040] dark:text-[#D4D4D4] sm:items-center">
            <input
              type="checkbox"
              checked={triggerFirstRun}
              onChange={(e) => setTriggerFirstRun(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[#111111] dark:accent-[#FAFAFA] sm:mt-0"
            />
            <span>Send my first test briefing immediately after creating the repo</span>
          </label>
        </div>

        {error && (
          <div className="rounded-md border border-[#A3A3A3] bg-[#F5F5F5] px-3.5 py-2.5 text-xs break-words text-[#111111] dark:border-[#525252] dark:bg-[#1C1C1C] dark:text-[#FAFAFA]">
            {error}
          </div>
        )}

        <div className="flex flex-col gap-2.5 pt-2 sm:flex-row sm:items-center">
          <button
            type="submit"
            disabled={!ghUser || provisioning}
            className="flex h-11 flex-1 items-center justify-center gap-2 rounded-md bg-[#111111] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#262626] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#FAFAFA] dark:text-[#0A0A0A] dark:hover:bg-[#E5E5E5]"
          >
            {provisioning ? (
              <>
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                <span>Creating Repository &amp; Secrets...</span>
              </>
            ) : ghUser ? (
              <span className="truncate">
                Create {ghUser.login}/{repoName || "my-daily-briefing"}
              </span>
            ) : (
              <span>Sign in with GitHub Above</span>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadZip}
            disabled={downloading}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-md border border-[#D4D4D4] bg-white px-4 text-xs font-semibold text-[#111111] transition-colors hover:border-[#111111] hover:bg-[#FAFAFA] dark:border-[#333333] dark:bg-[#141414] dark:text-[#FAFAFA] dark:hover:border-[#FAFAFA]"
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
    </section>
  );
}
