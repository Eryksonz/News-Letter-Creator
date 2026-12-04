"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  Github,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Rocket,
  ShieldCheck,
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
      setError("Please enter the email address where you want your daily newsletter delivered.");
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
      // Clear keys from client memory right after provisioning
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

  if (result) {
    return (
      <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-5 shadow-sm dark:border-emerald-900/60 dark:bg-emerald-950/30">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <div className="flex-1 space-y-3">
            <div>
              <p className="text-[11px] font-bold tracking-widest text-emerald-700 uppercase dark:text-emerald-400">
                Repository Live
              </p>
              <h3 className="font-editorial text-xl font-bold text-slate-900 dark:text-white">
                {result.fullName} is ready!
              </h3>
              <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
                {result.firstRunNote}
              </p>
            </div>

            <div className="rounded-xl border border-emerald-200/80 bg-white/80 p-3 text-xs text-slate-700 dark:border-emerald-900/40 dark:bg-slate-900/70 dark:text-slate-300">
              <div>
                <strong>Files committed:</strong> {result.filesCommitted} files on{" "}
                <code className="font-mono">{result.defaultBranch}</code> (includes your{" "}
                <code className="font-mono">config/profile.json</code>, tailored feeds, Python engine, and DST-proof daily GitHub Actions schedule)
              </div>
              <div className="mt-1">
                <strong>Encrypted Actions Secrets set:</strong>{" "}
                {result.secretsSet.length > 0 ? result.secretsSet.join(", ") : "None (add them in Repo Settings → Secrets)"}
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <a
                href={result.actionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 rounded-xl bg-blue-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                <Rocket className="h-3.5 w-3.5" />
                Watch Live Run in Actions
                <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href={result.repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <Github className="h-3.5 w-3.5" />
                Open GitHub Repo
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-2xl border-2 border-blue-900/15 bg-white p-5 shadow-md dark:border-blue-500/30 dark:bg-slate-900">
      {/* Header + Summary */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div>
          <p className="text-[11px] font-bold tracking-widest text-blue-700 uppercase dark:text-blue-400">
            Ready to Create Your GitHub Newsletter
          </p>
          <h3 className="font-editorial text-xl font-bold text-slate-900 dark:text-white">
            {profile.newsletter_title || `${profile.user.name || "Your"}'s Daily Briefing`}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Sending to <span className="font-semibold text-slate-700 dark:text-slate-200">{profile.user.email}</span> ·{" "}
            {profile.delivery.weekdays_only ? "US trading days" : "Daily"} at {profile.delivery.time_et} ET · ~
            {profile.format.target_read_minutes} min read
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenPreview}
          className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Eye className="h-3.5 w-3.5" />
          Preview Email
        </button>
      </div>

      {/* Compact Blueprint */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
          <p className="mb-1.5 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
            Topic Weights
          </p>
          <div className="space-y-1 text-xs">
            {profile.topics.map((t) => (
              <div key={t.name} className="flex justify-between">
                <span className="font-medium text-slate-800 dark:text-slate-200">{t.name}</span>
                <span className="font-mono font-semibold text-blue-700 dark:text-blue-400">
                  {Math.round(t.weight * 100)}%
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
          <p className="mb-1.5 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
            Scope &amp; Extras
          </p>
          <p className="text-slate-700 dark:text-slate-300">
            <strong>Geo:</strong> {Math.round(profile.geography.us * 100)}% US /{" "}
            {Math.round(profile.geography.global * 100)}% Global
          </p>
          <p className="mt-1 text-slate-700 dark:text-slate-300">
            <strong>Markets:</strong> {profile.markets.indexes.length} index(es),{" "}
            {profile.markets.commodities.length} commodit{profile.markets.commodities.length === 1 ? "y" : "ies"}
          </p>
          {(profile.sports.teams.length > 0 || profile.misc_topics.length > 0) && (
            <p className="mt-1 text-slate-700 dark:text-slate-300">
              <strong>Corner:</strong>{" "}
              {[...profile.sports.teams, ...profile.misc_topics.map((m) => m.name)].join(", ")}
            </p>
          )}
        </div>
      </div>

      {oauthError && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
          {oauthError === "oauth_not_configured"
            ? "GitHub OAuth isn't configured in .env yet (add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET). You can still download the complete ready-to-push repo ZIP right below!"
            : `GitHub sign-in didn't complete (${oauthError}). Please try connecting again.`}
        </div>
      )}

      {/* Step 1: GitHub Connection */}
      <div className="mt-5 space-y-4">
        <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-900 text-xs font-bold text-white dark:bg-blue-600">
                1
              </span>
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Connect Your GitHub Account
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Creates a private repository in your own GitHub account to run daily for free.
                </p>
              </div>
            </div>

            {ghLoading ? (
              <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
            ) : ghUser ? (
              <div className="flex items-center gap-2.5 rounded-full border border-emerald-200 bg-emerald-50 py-1 pr-2.5 pl-1.5 dark:border-emerald-900/50 dark:bg-emerald-950/40">
                {ghUser.avatarUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={ghUser.avatarUrl}
                    alt={ghUser.login}
                    className="h-6 w-6 rounded-full"
                  />
                )}
                <span className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                  @{ghUser.login}
                </span>
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="ml-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  title="Disconnect GitHub"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <a
                href="/api/auth/github"
                onClick={onBeforeOAuthRedirect}
                className="flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100"
              >
                <Github className="h-4 w-4" />
                Sign in with GitHub
              </a>
            )}
          </div>
          {!ghLoading && !ghConfigured && !ghUser && (
            <p className="mt-2.5 text-[11px] text-amber-700 dark:text-amber-300">
              Note: Set <code className="font-mono">GITHUB_CLIENT_ID</code> and{" "}
              <code className="font-mono">GITHUB_CLIENT_SECRET</code> in <code className="font-mono">.env</code> to enable 1-click OAuth repo creation, or use Download ZIP below.
            </p>
          )}
        </div>

        {/* Step 2: Repo Settings & Free API Keys */}
        <form onSubmit={handleProvision} className="space-y-4">
          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <div className="mb-3 flex items-center gap-2.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-900 text-xs font-bold text-white dark:bg-blue-600">
                2
              </span>
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Repository &amp; Your Free API Keys
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Encrypted straight into your GitHub Actions Secrets via Libsodium—never saved on our server.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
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
                  className="w-full rounded-lg border border-blue-700/60 bg-[#1e3a8a] px-3 py-2 text-xs text-white caret-white placeholder:text-blue-200/70 focus:border-blue-400 focus:bg-[#1e3a8a] focus:ring-2 focus:ring-blue-400/30 focus:outline-none"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Repository Name
                  </label>
                  <input
                    type="text"
                    required
                    value={repoName}
                    onChange={(e) => setRepoName(e.target.value)}
                    placeholder="my-daily-briefing"
                    className="w-full rounded-lg border border-blue-700/60 bg-[#1e3a8a] px-3 py-2 font-mono text-xs text-white caret-white placeholder:text-blue-200/70 focus:border-blue-400 focus:bg-[#1e3a8a] focus:ring-2 focus:ring-blue-400/30 focus:outline-none"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={isPrivate}
                      onChange={(e) => setIsPrivate(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-900"
                    />
                    <Lock className="h-3.5 w-3.5 text-slate-400" />
                    Private repo
                  </label>
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <KeyRound className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                    Gemini API Key (Free)
                  </label>
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    Get free key at AI Studio
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <input
                  type="password"
                  value={geminiApiKey}
                  onChange={(e) => setGeminiApiKey(e.target.value)}
                  placeholder="AIza..."
                  autoComplete="off"
                  className="w-full rounded-lg border border-blue-700/60 bg-[#1e3a8a] px-3 py-2 font-mono text-xs text-white caret-white placeholder:text-blue-200/70 focus:border-blue-400 focus:bg-[#1e3a8a] focus:ring-2 focus:ring-blue-400/30 focus:outline-none"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <KeyRound className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                    Resend API Key (Free)
                  </label>
                  <a
                    href="https://resend.com/api-keys"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    Get free key at Resend
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <input
                  type="password"
                  value={resendApiKey}
                  onChange={(e) => setResendApiKey(e.target.value)}
                  placeholder="re_..."
                  autoComplete="off"
                  className="w-full rounded-lg border border-blue-700/60 bg-[#1e3a8a] px-3 py-2 font-mono text-xs text-white caret-white placeholder:text-blue-200/70 focus:border-blue-400 focus:bg-[#1e3a8a] focus:ring-2 focus:ring-blue-400/30 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Sign up for Resend with <strong>{profile.user.email}</strong> so{" "}
                  <code className="font-mono">onboarding@resend.dev</code> delivers straight to your inbox with no domain needed.
                </p>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  {showAdvanced ? "Hide" : "Optional:"} custom Resend &ldquo;From&rdquo; domain
                </button>
                {showAdvanced && (
                  <input
                    type="text"
                    value={resendFrom}
                    onChange={(e) => setResendFrom(e.target.value)}
                    placeholder="Daily Briefing <briefing@yourdomain.com>"
                    className="mt-1.5 w-full rounded-lg border border-blue-700/60 bg-[#1e3a8a] px-3 py-2 text-xs text-white caret-white placeholder:text-blue-200/70 focus:border-blue-400 focus:bg-[#1e3a8a] focus:ring-2 focus:ring-blue-400/30 focus:outline-none"
                  />
                )}
              </div>

              <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={triggerFirstRun}
                  onChange={(e) => setTriggerFirstRun(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-900"
                />
                Send my first live briefing immediately after creating the repo
              </label>
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={!ghUser || provisioning}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-blue-900 px-5 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              {provisioning ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Creating Repo &amp; Encrypting Secrets...
                </>
              ) : (
                <>
                  <Rocket className="h-4 w-4" />
                  {ghUser
                    ? `Create ${ghUser.login}/${repoName || "my-daily-briefing"}`
                    : "Sign in with GitHub Above to Deploy"}
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={downloading}
              className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              title="Download the complete standalone repository as a ZIP file"
            >
              {downloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              Download ZIP
            </button>
          </div>

          <p className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            Your API keys are encrypted with GitHub&apos;s public key and discarded immediately after setup.
          </p>
        </form>
      </div>
    </div>
  );
}
