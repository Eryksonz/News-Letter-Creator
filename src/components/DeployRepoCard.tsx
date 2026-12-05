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
  const [repoName, setRepoName] = useState(() => defaultRepoSlug(profile));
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
    if (profile.user.email && !recipientEmail) {
      setRecipientEmail(profile.user.email);
    }
  }, [profile.user.email, recipientEmail]);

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
    "w-full rounded-sm border border-[#1E3A8A] bg-[#1E3A8A] px-3 py-2 text-xs text-white caret-white placeholder:text-[#BFDBFE] focus:border-[#2563EB] focus:bg-[#1E3A8A] focus:outline-none";

  if (result) {
    return (
      <section className="rounded-sm border border-[#BFDBFE] bg-[#EFF6FF] p-6">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm bg-[#1E3A8A] text-white">
            <Check className="h-3.5 w-3.5" />
          </span>
          <div className="flex-1 space-y-4">
            <div>
              <p className="text-[11px] font-bold tracking-[0.12em] uppercase text-[#1D4ED8]">
                Repository Created
              </p>
              <h3 className="font-serif text-2xl font-bold text-[#0F172A] mt-0.5">
                {result.fullName}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#334155]">
                {result.firstRunNote}
              </p>
            </div>

            <div className="rounded-sm border border-[#DBEAFE] bg-white p-3.5 text-xs text-[#475569] space-y-1">
              <div>
                <strong className="text-[#0F172A]">Committed:</strong>{" "}
                <span className="tabular-nums">{result.filesCommitted}</span> files on{" "}
                <code className="font-mono">{result.defaultBranch}</code> (includes{" "}
                <code className="font-mono">config/profile.json</code>, feeds, Python engine, and daily GitHub Actions workflow)
              </div>
              <div>
                <strong className="text-[#0F172A]">Encrypted Secrets:</strong>{" "}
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
                className="inline-flex items-center gap-1.5 rounded-sm bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8]"
              >
                <span>Open GitHub Actions</span>
                <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href={result.repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-sm border border-[#1E3A8A] bg-white px-4 py-2 text-xs font-semibold text-[#1E3A8A] transition-colors hover:bg-[#EFF6FF]"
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
    <section className="rounded-sm border border-[#CBD5E1] bg-white p-6">
      {/* Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[#E2E8F0] pb-4">
        <div>
          <p className="text-[11px] font-bold tracking-[0.12em] uppercase text-[#1D4ED8]">
            Create Your GitHub Newsletter
          </p>
          <h2 className="font-serif text-2xl font-bold text-[#0F172A] mt-0.5">
            {profile.newsletter_title || `${profile.user.name || "Your"}'s Daily Briefing`}
          </h2>
          <p className="mt-1 text-xs text-[#64748B] tabular-nums">
            {profile.delivery.weekdays_only ? "US trading days" : "Daily"} at {profile.delivery.time_et} ET · ~
            {profile.format.target_read_minutes} min read · {Math.round(profile.geography.us * 100)}% US /{" "}
            {Math.round(profile.geography.global * 100)}% Global
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenPreview}
          className="rounded-sm border border-[#1E3A8A] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1E3A8A] transition-colors hover:bg-[#EFF6FF]"
        >
          Email Preview
        </button>
      </div>

      {/* Compact Configuration Summary */}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
          <p className="mb-2 text-[11px] font-bold tracking-[0.1em] uppercase text-[#64748B]">
            Topic Weightings
          </p>
          <div className="space-y-1 text-xs">
            {profile.topics.map((t) => (
              <div key={t.name} className="flex justify-between">
                <span className="font-semibold text-[#0F172A]">{t.name}</span>
                <span className="font-semibold text-[#1D4ED8] tabular-nums">
                  {Math.round(t.weight * 100)}%
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs text-[#475569] space-y-1">
          <p className="mb-2 text-[11px] font-bold tracking-[0.1em] uppercase text-[#64748B]">
            Tracked Markets &amp; Beats
          </p>
          <p className="tabular-nums">
            <strong className="text-[#0F172A]">Markets:</strong> {profile.markets.indexes.length} index(es),{" "}
            {profile.markets.commodities.length} commodit{profile.markets.commodities.length === 1 ? "y" : "ies"}
          </p>
          {(profile.sports.teams.length > 0 || profile.misc_topics.length > 0) && (
            <p>
              <strong className="text-[#0F172A]">Sports &amp; Culture:</strong>{" "}
              {[...profile.sports.teams, ...profile.misc_topics.map((m) => m.name)].join(", ")}
            </p>
          )}
          {profile.sports.teams.length === 0 && profile.misc_topics.length === 0 && (
            <p className="text-[#64748B]">Strictly markets and chosen sectors.</p>
          )}
        </div>
      </div>

      {oauthError && (
        <div className="mt-4 rounded-sm border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2.5 text-xs text-[#1E3A8A]">
          {oauthError === "oauth_not_configured" ? (
            "GitHub OAuth is not configured in environment variables yet (GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET). Use Download ZIP below to get your repository."
          ) : (
            <>
              GitHub sign-in did not complete (<strong>{oauthError}</strong>). Make sure your GitHub OAuth App&apos;s{" "}
              <strong>Authorization callback URL</strong> is set to{" "}
              <code className="font-mono">
                {typeof window !== "undefined" ? `${window.location.origin}/api/auth/github/callback` : "/api/auth/github/callback"}
              </code>
              .
            </>
          )}
        </div>
      )}

      {/* Step 1: Connect GitHub */}
      <div className="mt-6 pt-5 border-t border-[#E2E8F0]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-lg font-semibold text-[#0F172A]">
              1. Connect GitHub Account
            </h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Creates a repository under your GitHub account with a daily Actions schedule.
            </p>
          </div>

          {ghLoading ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#64748B]" />
          ) : ghUser ? (
            <div className="flex items-center gap-2 rounded-sm border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-1.5">
              {ghUser.avatarUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={ghUser.avatarUrl}
                  alt={ghUser.login}
                  className="h-5 w-5 rounded-sm"
                />
              )}
              <span className="text-xs font-semibold text-[#1E3A8A]">@{ghUser.login}</span>
              <button
                type="button"
                onClick={handleDisconnect}
                className="ml-1 text-[#64748B] hover:text-[#0F172A]"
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
              className="inline-flex items-center gap-2 rounded-sm bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8]"
            >
              <Github className="h-3.5 w-3.5" />
              <span>Sign in with GitHub</span>
            </button>
          )}
        </div>
        {!ghLoading && !ghConfigured && !ghUser && (
          <p className="mt-2 text-xs text-[#64748B]">
            Add <code className="font-mono">GITHUB_CLIENT_ID</code> and{" "}
            <code className="font-mono">GITHUB_CLIENT_SECRET</code> to enable 1-click creation, or download the ZIP below.
          </p>
        )}
      </div>

      {/* Step 2: Repo Settings & API Keys */}
      <form onSubmit={handleProvision} className="mt-6 pt-5 border-t border-[#E2E8F0] space-y-4">
        <div>
          <h3 className="font-serif text-lg font-semibold text-[#0F172A]">
            2. Repository &amp; Free API Keys
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            Keys are encrypted with GitHub&apos;s public key directly into your repository&apos;s Actions Secrets and discarded immediately.
          </p>
        </div>

        <div className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#0F172A]">
              Recipient Email Address
            </label>
            <input
              type="email"
              required
              value={recipientEmail}
              onChange={(e) => {
                setRecipientEmail(e.target.value);
                onUpdateEmail?.(e.target.value);
              }}
              placeholder="you@example.com"
              className={inputClass}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[#0F172A]">
                Repository Name
              </label>
              <input
                type="text"
                required
                value={repoName}
                onChange={(e) => setRepoName(e.target.value)}
                placeholder="my-daily-briefing"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#334155]">
                <input
                  type="checkbox"
                  checked={isPrivate}
                  onChange={(e) => setIsPrivate(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#1D4ED8]"
                />
                <span>Private repository</span>
              </label>
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-semibold text-[#0F172A]">
                Gemini API Key (Free tier)
              </label>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-[#1D4ED8] hover:underline"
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
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-semibold text-[#0F172A]">
                Resend API Key (Free tier)
              </label>
              <a
                href="https://resend.com/api-keys"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-[#1D4ED8] hover:underline"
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
            <p className="mt-1 text-xs text-[#64748B]">
              Use the same email you signed up for Resend with ({effectiveProfile.user.email || "your email"}) so{" "}
              <code className="font-mono">onboarding@resend.dev</code> delivers without a custom domain.
            </p>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="text-xs text-[#64748B] hover:text-[#1D4ED8] underline-offset-2 hover:underline"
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

          <label className="inline-flex cursor-pointer items-center gap-2 pt-1 text-xs text-[#334155]">
            <input
              type="checkbox"
              checked={triggerFirstRun}
              onChange={(e) => setTriggerFirstRun(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#1D4ED8]"
            />
            <span>Run workflow immediately after creating the repository</span>
          </label>
        </div>

        {error && (
          <div className="rounded-sm border border-[#FCA5A5] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#B91C1C]">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="submit"
            disabled={!ghUser || provisioning}
            className="flex flex-1 items-center justify-center gap-2 rounded-sm bg-[#1E3A8A] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-45"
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
            className="inline-flex items-center gap-1.5 rounded-sm border border-[#1E3A8A] bg-white px-4 py-2.5 text-xs font-semibold text-[#1E3A8A] transition-colors hover:bg-[#EFF6FF]"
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
