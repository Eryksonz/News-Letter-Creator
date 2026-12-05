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
  onOpenPreview,
  onBeforeOAuthRedirect,
  oauthError,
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
    if (!emailTouched && profile.user.email) {
      setRecipientEmail(profile.user.email);
    }
  }, [profile.user.email, emailTouched]);

  useEffect(() => {
    if (!repoNameTouched) {
      setRepoName(defaultRepoSlug(profile));
    }
  }, [profile.newsletter_title, profile.user.name, repoNameTouched]);

  const effectiveProfile: NewsletterProfile = {
    ...profile,
    user: {
      ...profile.user,
      email: recipientEmail.trim().toLowerCase() || profile.user.email,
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
      setError("Enter the email address where you want your daily briefing delivered.");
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
    "w-full rounded-sm border border-[#D4D4D4] bg-neutral-100/75 px-3 py-2 text-xs text-[#111111] caret-[#111111] placeholder:text-[#737373] focus:border-[#111111] focus:bg-neutral-100 focus:outline-none dark:border-[#333333] dark:bg-neutral-900/75 dark:text-[#FAFAFA] dark:caret-[#FAFAFA] dark:placeholder:text-[#737373] dark:focus:border-[#FAFAFA] dark:focus:bg-neutral-900";

  if (result) {
    return (
      <section className="rounded-sm border border-[#D4D4D4] bg-[#FAFAFA] p-6 dark:border-[#404040] dark:bg-[#141414]">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm bg-[#111111] text-white dark:bg-[#FAFAFA] dark:text-[#0A0A0A]">
            <Check className="h-3.5 w-3.5" />
          </span>
          <div className="flex-1 space-y-4">
            <div>
              <p className="text-[11px] font-bold tracking-[0.12em] uppercase text-[#525252] dark:text-[#A3A3A3]">
                Repository Created
              </p>
              <h3 className="font-serif text-2xl font-bold text-[#111111] dark:text-[#FAFAFA] mt-0.5">
                {result.fullName}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#404040] dark:text-[#D4D4D4]">
                {result.firstRunNote}
              </p>
            </div>

            <div className="rounded-sm border border-[#E5E5E5] bg-white p-3.5 text-xs text-[#525252] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#A3A3A3] space-y-1">
              <div>
                <strong className="text-[#111111] dark:text-[#FAFAFA]">Committed:</strong>{" "}
                <span className="tabular-nums">{result.filesCommitted}</span> files on{" "}
                <code className="font-mono">{result.defaultBranch}</code> (includes{" "}
                <code className="font-mono">config/profile.json</code>, feeds, Python engine, and daily GitHub Actions workflow)
              </div>
              <div>
                <strong className="text-[#111111] dark:text-[#FAFAFA]">Encrypted Secrets:</strong>{" "}
                {result.secretsSet.length > 0
                  ? result.secretsSet.join(", ")
                  : "None (add them in Settings → Secrets → Actions)"}
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <a
                href={result.actionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-sm bg-[#111111] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#262626] dark:bg-[#FAFAFA] dark:text-[#0A0A0A] dark:hover:bg-[#E5E5E5]"
              >
                <span>Open GitHub Actions</span>
                <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href={result.repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-sm border border-[#111111] bg-white px-4 py-2 text-xs font-semibold text-[#111111] transition-colors hover:bg-[#F5F5F5] dark:border-[#FAFAFA] dark:bg-[#0A0A0A] dark:text-[#FAFAFA] dark:hover:bg-[#1F1F1F]"
              >
                <Github className="h-3.5 w-3.5" />
                <span>View Repository</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-sm border border-[#D4D4D4] bg-white p-6 dark:border-[#333333] dark:bg-[#141414]">
      {/* Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[#E5E5E5] dark:border-[#262626] pb-4">
        <div>
          <p className="text-[11px] font-bold tracking-[0.12em] uppercase text-[#525252] dark:text-[#A3A3A3]">
            Create Your GitHub Newsletter
          </p>
          <h2 className="font-serif text-2xl font-bold text-[#111111] dark:text-[#FAFAFA] mt-0.5">
            {profile.newsletter_title || `${profile.user.name || "Your"}'s Daily Briefing`}
          </h2>
          <p className="mt-1 text-xs text-[#737373] dark:text-[#A3A3A3] tabular-nums">
            {profile.delivery.weekdays_only ? "US trading days" : "Daily"} at {profile.delivery.time_et} ET · ~
            {profile.format.target_read_minutes} min read · {Math.round(profile.geography.us * 100)}% US /{" "}
            {Math.round(profile.geography.global * 100)}% Global
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenPreview}
          className="rounded-sm border border-[#111111] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#111111] transition-colors hover:bg-[#F5F5F5] dark:border-[#FAFAFA] dark:bg-[#0A0A0A] dark:text-[#FAFAFA] dark:hover:bg-[#1F1F1F]"
        >
          Email Preview
        </button>
      </div>

      {/* Compact Configuration Summary */}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="rounded-sm border border-[#E5E5E5] bg-[#FAFAFA] p-3.5 dark:border-[#262626] dark:bg-[#0A0A0A]">
          <p className="mb-2 text-[11px] font-bold tracking-[0.1em] uppercase text-[#737373] dark:text-[#A3A3A3]">
            Topic Weightings
          </p>
          <div className="space-y-1 text-xs">
            {profile.topics.map((t) => (
              <div key={t.name} className="flex justify-between gap-2">
                <span className="font-semibold text-[#111111] dark:text-[#FAFAFA]">{t.name}</span>
                <span className="font-semibold text-[#404040] dark:text-[#D4D4D4] tabular-nums">
                  {Math.round(t.weight * 100)}%
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-sm border border-[#E5E5E5] bg-[#FAFAFA] p-3.5 text-xs text-[#525252] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#D4D4D4] space-y-1">
          <p className="mb-2 text-[11px] font-bold tracking-[0.1em] uppercase text-[#737373] dark:text-[#A3A3A3]">
            Tracked Markets &amp; Beats
          </p>
          <p className="tabular-nums">
            <strong className="text-[#111111] dark:text-[#FAFAFA]">Markets:</strong> {profile.markets.indexes.length} index(es),{" "}
            {profile.markets.commodities.length} commodit{profile.markets.commodities.length === 1 ? "y" : "ies"}
          </p>
          {(profile.sports.teams.length > 0 || profile.misc_topics.length > 0) && (
            <p>
              <strong className="text-[#111111] dark:text-[#FAFAFA]">Sports &amp; Culture:</strong>{" "}
              {[...profile.sports.teams, ...profile.misc_topics.map((m) => m.name)].join(", ")}
            </p>
          )}
          {profile.sports.teams.length === 0 && profile.misc_topics.length === 0 && (
            <p className="text-[#737373] dark:text-[#A3A3A3]">Strictly markets and chosen sectors.</p>
          )}
        </div>
      </div>

      {oauthError && (
        <div className="mt-4 rounded-sm border border-[#D4D4D4] bg-[#F7F7F7] px-3.5 py-2.5 text-xs text-[#262626] dark:border-[#404040] dark:bg-[#171717] dark:text-[#D4D4D4]">
          {oauthError === "oauth_not_configured" ? (
            "GitHub OAuth is not configured in environment variables yet (GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET). Use Download ZIP below to get your repository."
          ) : (
            <>
              GitHub sign-in did not complete (<strong>{oauthError}</strong>). Make sure your GitHub OAuth App&apos;s{" "}
              <strong>Authorization callback URL</strong> is set to{" "}
              <code className="font-mono">
                {typeof window !== "undefined"
                  ? `${window.location.origin}/api/auth/github/callback`
                  : "/api/auth/github/callback"}
              </code>
              .
            </>
          )}
        </div>
      )}

      {/* Step 1: Connect GitHub */}
      <div className="mt-6 pt-5 border-t border-[#E5E5E5] dark:border-[#262626]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-lg font-semibold text-[#111111] dark:text-[#FAFAFA]">
              1. Connect GitHub Account
            </h3>
            <p className="text-xs text-[#737373] dark:text-[#A3A3A3] mt-0.5">
              Creates a repository under your GitHub account with a daily Actions schedule.
            </p>
          </div>

          {ghLoading ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#737373]" />
          ) : ghUser ? (
            <div className="flex items-center gap-2 rounded-sm border border-[#D4D4D4] bg-[#F7F7F7] px-3 py-1.5 dark:border-[#404040] dark:bg-[#171717]">
              {ghUser.avatarUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={ghUser.avatarUrl}
                  alt={ghUser.login}
                  className="h-5 w-5 rounded-sm grayscale"
                />
              )}
              <span className="text-xs font-semibold text-[#111111] dark:text-[#FAFAFA]">
                @{ghUser.login}
              </span>
              <button
                type="button"
                onClick={handleDisconnect}
                className="ml-1 text-[#737373] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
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
              className="inline-flex items-center gap-2 rounded-sm bg-[#111111] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#262626] dark:bg-[#FAFAFA] dark:text-[#0A0A0A] dark:hover:bg-[#E5E5E5]"
            >
              <Github className="h-3.5 w-3.5" />
              <span>Sign in with GitHub</span>
            </button>
          )}
        </div>
        {!ghLoading && !ghConfigured && !ghUser && (
          <p className="mt-2 text-xs text-[#737373] dark:text-[#A3A3A3]">
            Add <code className="font-mono">GITHUB_CLIENT_ID</code> and{" "}
            <code className="font-mono">GITHUB_CLIENT_SECRET</code> to enable 1-click creation, or download the ZIP below.
          </p>
        )}
      </div>

      {/* Step 2: Repo Settings & API Keys */}
      <form onSubmit={handleProvision} className="mt-6 pt-5 border-t border-[#E5E5E5] dark:border-[#262626] space-y-4">
        <div>
          <h3 className="font-serif text-lg font-semibold text-[#111111] dark:text-[#FAFAFA]">
            2. Repository &amp; Free API Keys
          </h3>
          <p className="text-xs text-[#737373] dark:text-[#A3A3A3] mt-0.5">
            Keys are encrypted with GitHub&apos;s public key directly into your repository&apos;s Actions Secrets and discarded immediately.
          </p>
        </div>

        <div className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#111111] dark:text-[#E5E5E5]">
              Recipient Email Address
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

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[#111111] dark:text-[#E5E5E5]">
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
                className={`${inputClass} font-mono`}
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#404040] dark:text-[#D4D4D4]">
                <input
                  type="checkbox"
                  checked={isPrivate}
                  onChange={(e) => setIsPrivate(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#111111] dark:accent-[#FAFAFA]"
                />
                <span>Private repository</span>
              </label>
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-[#111111] dark:text-[#E5E5E5]">
                Gemini API Key (Free tier)
              </label>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-[#404040] underline underline-offset-2 hover:text-[#111111] dark:text-[#D4D4D4] dark:hover:text-white"
              >
                <span>Get key at AI Studio</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <input
              type="password"
              value={geminiApiKey}
              onChange={(e) => setGeminiApiKey(e.target.value)}
              placeholder="AIza..."
              autoComplete="off"
              className={`${inputClass} font-mono`}
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-[#111111] dark:text-[#E5E5E5]">
                Resend API Key (Free tier)
              </label>
              <a
                href="https://resend.com/api-keys"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-[#404040] underline underline-offset-2 hover:text-[#111111] dark:text-[#D4D4D4] dark:hover:text-white"
              >
                <span>Get key at Resend</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <input
              type="password"
              value={resendApiKey}
              onChange={(e) => setResendApiKey(e.target.value)}
              placeholder="re_..."
              autoComplete="off"
              className={`${inputClass} font-mono`}
            />
            <p className="mt-1 text-xs text-[#737373] dark:text-[#A3A3A3]">
              Use the same email you signed up for Resend with ({effectiveProfile.user.email || "your email"}) so{" "}
              <code className="font-mono">onboarding@resend.dev</code> delivers without a custom domain.
            </p>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="text-xs text-[#737373] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white underline-offset-2 hover:underline"
            >
              {showAdvanced ? "Hide custom From address" : "Optional: custom Resend From domain"}
            </button>
            {showAdvanced && (
              <input
                type="text"
                value={resendFrom}
                onChange={(e) => setResendFrom(e.target.value)}
                placeholder="Daily Briefing <briefing@yourdomain.com>"
                className={`${inputClass} mt-1.5`}
              />
            )}
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 pt-1 text-xs text-[#404040] dark:text-[#D4D4D4]">
            <input
              type="checkbox"
              checked={triggerFirstRun}
              onChange={(e) => setTriggerFirstRun(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#111111] dark:accent-[#FAFAFA]"
            />
            <span>Run workflow immediately after creating the repository</span>
          </label>
        </div>

        {error && (
          <div className="rounded-sm border border-[#A3A3A3] bg-[#F5F5F5] px-3.5 py-2.5 text-xs text-[#111111] dark:border-[#525252] dark:bg-[#1F1F1F] dark:text-[#FAFAFA]">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="submit"
            disabled={!ghUser || provisioning}
            className="flex flex-1 items-center justify-center gap-2 rounded-sm bg-[#111111] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#262626] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#FAFAFA] dark:text-[#0A0A0A] dark:hover:bg-[#E5E5E5]"
          >
            {provisioning ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Creating Repository &amp; Encrypting Secrets...</span>
              </>
            ) : ghUser ? (
              <span>Create {ghUser.login}/{repoName || "my-daily-briefing"}</span>
            ) : (
              <span>Sign in with GitHub Above to Create Repo</span>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadZip}
            disabled={downloading}
            className="inline-flex items-center gap-1.5 rounded-sm border border-[#111111] bg-white px-4 py-2.5 text-xs font-semibold text-[#111111] transition-colors hover:bg-[#F5F5F5] dark:border-[#FAFAFA] dark:bg-[#0A0A0A] dark:text-[#FAFAFA] dark:hover:bg-[#1F1F1F]"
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
