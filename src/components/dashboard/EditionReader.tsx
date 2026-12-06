"use client";

import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  Bookmark,
  Check,
  Code2,
  Copy,
  Download,
  Globe,
  Loader2,
  Mail,
  Monitor,
  Newspaper,
  RefreshCw,
  Send,
  Smartphone,
  Sparkles,
  ThumbsUp,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { MARKET_ASSETS } from "@/lib/catalog";
import type { DigestRunRecord, NewsletterProfile, StoryItem } from "@/lib/types";

interface EditionReaderProps {
  profile: NewsletterProfile;
  editionStories: StoryItem[];
  miscStories: StoryItem[];
  moreStories: StoryItem[];
  emailHtml: string;
  loadingStories: boolean;
  loadingEmail: boolean;
  liveSourceCount: number;
  feedMode: "live" | "mixed" | "curated";
  runs: DigestRunRecord[];
  bookmarkedIds: Set<string>;
  onToggleBookmark: (story: StoryItem) => void;
  onBoostTopic: (topicName: string) => void;
  onRefreshStories: () => void;
  onOpenMoreStories: () => void;
  onOpenTopics: () => void;
  onSendSample?: () => void;
  sendingSample?: boolean;
  hasSubscriberToken: boolean;
}

function relativeTime(iso: string): string {
  const diffMs = Date.now() - Date.parse(iso);
  if (!Number.isFinite(diffMs) || diffMs < 0) return "Just now";
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function EditionReader({
  profile,
  editionStories,
  miscStories,
  moreStories,
  emailHtml,
  loadingStories,
  loadingEmail,
  liveSourceCount,
  feedMode,
  runs,
  bookmarkedIds,
  onToggleBookmark,
  onBoostTopic,
  onRefreshStories,
  onOpenMoreStories,
  onOpenTopics,
  onSendSample,
  sendingSample,
  hasSubscriberToken,
}: EditionReaderProps) {
  const [viewMode, setViewMode] = useState<"web" | "email">("web");
  const [emailViewport, setEmailViewport] = useState<"desktop" | "mobile">("desktop");
  const [selectedRunId, setSelectedRunId] = useState<string>("live");
  const [copiedHtml, setCopiedHtml] = useState(false);

  const selectedRun = useMemo(
    () => (selectedRunId === "live" ? null : runs.find((r) => r.id === selectedRunId) || null),
    [runs, selectedRunId]
  );

  const activeEmailHtml = selectedRun?.html_content || emailHtml;
  const secSet = new Set(profile.format.sections);

  const selectedAssets = useMemo(
    () =>
      [...profile.markets.indexes, ...profile.markets.commodities]
        .map((id) => MARKET_ASSETS.find((a) => a.id === id))
        .filter((a): a is NonNullable<typeof a> => Boolean(a)),
    [profile.markets]
  );

  const todayLabel = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date());

  const sportsItems = miscStories.filter((s) => s.category === "sports");
  const cultureItems = miscStories.filter((s) => s.category === "misc");

  const handleCopyHtml = async () => {
    try {
      await navigator.clipboard.writeText(activeEmailHtml);
      setCopiedHtml(true);
      setTimeout(() => setCopiedHtml(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleDownloadHtml = () => {
    const blob = new Blob([activeEmailHtml], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const slug = (profile.newsletter_title || "daily-briefing")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-");
    a.download = `${slug}-edition.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Control Strip: Web vs Email Switcher + Archive + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E5E5] bg-[#FAFAFA] p-3 dark:border-[#262626] dark:bg-[#111111]">
        <div className="flex flex-wrap items-center gap-2">
          {/* Format Switcher */}
          <div className="inline-flex rounded-full border border-[#E5E5E5] bg-white p-0.5 dark:border-[#262626] dark:bg-[#0A0A0A]">
            <button
              type="button"
              onClick={() => {
                setViewMode("web");
                if (selectedRun) setSelectedRunId("live");
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all ${
                viewMode === "web"
                  ? "bg-[#111111] text-white dark:bg-white dark:text-[#0A0A0A]"
                  : "text-[#525252] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>Web Edition</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("email")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all ${
                viewMode === "email"
                  ? "bg-[#111111] text-white dark:bg-white dark:text-[#0A0A0A]"
                  : "text-[#525252] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Email Format</span>
            </button>
          </div>

          {/* Edition Selector when past runs exist */}
          {runs.length > 0 && (
            <select
              value={selectedRunId}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedRunId(next);
                if (next !== "live") setViewMode("email");
              }}
              aria-label="Select edition"
              className="h-8 rounded-full border border-[#E5E5E5] bg-white px-3 text-xs font-medium text-[#111111] focus:border-[#111111] focus:outline-none dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#FAFAFA]"
            >
              <option value="live">Live Edition (Today)</option>
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {new Date(r.created_at).toLocaleDateString()} — {r.subject.slice(0, 36)}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {viewMode === "email" && (
            <>
              <div className="hidden items-center gap-1 rounded-full border border-[#E5E5E5] bg-white p-0.5 dark:border-[#262626] dark:bg-[#0A0A0A] sm:inline-flex">
                <button
                  type="button"
                  onClick={() => setEmailViewport("desktop")}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    emailViewport === "desktop"
                      ? "bg-[#E5E5E5] text-[#111111] dark:bg-white dark:text-[#0A0A0A]"
                      : "text-[#737373] hover:text-[#111111] dark:text-[#A3A3A3]"
                  }`}
                >
                  <Monitor className="h-3 w-3" />
                  <span>Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEmailViewport("mobile")}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    emailViewport === "mobile"
                      ? "bg-[#E5E5E5] text-[#111111] dark:bg-white dark:text-[#0A0A0A]"
                      : "text-[#737373] hover:text-[#111111] dark:text-[#A3A3A3]"
                  }`}
                >
                  <Smartphone className="h-3 w-3" />
                  <span>Mobile</span>
                </button>
              </div>
              <button
                type="button"
                onClick={handleCopyHtml}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#E5E5E5] bg-white px-3 text-xs font-medium text-[#404040] transition-colors hover:border-[#A3A3A3] hover:text-[#111111] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#D4D4D4] dark:hover:border-[#525252]"
              >
                {copiedHtml ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedHtml ? "Copied" : "Copy HTML"}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadHtml}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#E5E5E5] bg-white px-3 text-xs font-medium text-[#404040] transition-colors hover:border-[#A3A3A3] hover:text-[#111111] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#D4D4D4] dark:hover:border-[#525252]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>HTML</span>
              </button>
            </>
          )}

          {viewMode === "web" && (
            <button
              type="button"
              onClick={onRefreshStories}
              disabled={loadingStories}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#E5E5E5] bg-white px-3 text-xs font-medium text-[#404040] transition-colors hover:border-[#A3A3A3] hover:text-[#111111] disabled:opacity-50 dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#D4D4D4] dark:hover:border-[#525252]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingStories ? "animate-spin" : ""}`} />
              <span>Refresh Feed</span>
            </button>
          )}

          {hasSubscriberToken && onSendSample && (
            <button
              type="button"
              onClick={onSendSample}
              disabled={sendingSample}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#111111] bg-[#111111] px-3.5 text-xs font-medium text-white transition-all hover:opacity-90 disabled:opacity-50 dark:border-white dark:bg-white dark:text-[#0A0A0A]"
            >
              {sendingSample ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>Email Me This</span>
            </button>
          )}
        </div>
      </div>

      {/* ================= WEB EDITION VIEW ================= */}
      {viewMode === "web" ? (
        <article className="overflow-hidden rounded-2xl border border-[#E5E5E5] bg-white dark:border-[#262626] dark:bg-[#0E0E0E]">
          {/* Editorial Newspaper Masthead */}
          <header className="border-b border-[#E5E5E5] px-6 py-7 dark:border-[#222222] sm:px-9">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-[0.09em] text-[#737373] dark:text-[#A3A3A3]">
              <span className="inline-flex items-center gap-1.5">
                <Newspaper className="h-3.5 w-3.5" />
                <span>Web Edition</span>
                <span>·</span>
                <span>
                  {feedMode === "curated"
                    ? "Curated Preview"
                    : `Live · ${liveSourceCount} sources`}
                </span>
              </span>
              <span className="tabular-nums">
                {profile.delivery.weekdays_only ? "Weekdays" : "Daily"} · {profile.delivery.time_et} ET
              </span>
            </div>

            <div className="mt-3 border-b-2 border-[#111111] pb-4 dark:border-[#FAFAFA]">
              <h2 className="font-serif text-3xl font-bold tracking-tight text-[#111111] dark:text-[#FAFAFA] sm:text-4xl">
                {profile.newsletter_title || "Daily Briefing"}
              </h2>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#525252] dark:text-[#A3A3A3]">
                <span>
                  {todayLabel} · Prepared for{" "}
                  <strong className="font-medium text-[#111111] dark:text-[#FAFAFA]">
                    {profile.user.name || "You"}
                  </strong>
                </span>
                <span className="tabular-nums">
                  ~{profile.format.target_read_minutes} min read ·{" "}
                  {Math.round(profile.geography.us * 100)}% US /{" "}
                  {Math.round(profile.geography.global * 100)}% Global
                </span>
              </div>
            </div>

            {/* Active Topic Weights Bar inside Masthead */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {[...profile.topics]
                  .sort((a, b) => b.weight - a.weight)
                  .map((t) => (
                    <span
                      key={t.name}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E5E5] bg-[#FAFAFA] px-2.5 py-0.5 text-[11px] font-medium text-[#262626] dark:border-[#262626] dark:bg-[#161616] dark:text-[#E5E5E5]"
                    >
                      <span>{t.name}</span>
                      <span className="font-mono text-[10px] text-[#737373] tabular-nums dark:text-[#A3A3A3]">
                        {Math.round(t.weight * 100)}%
                      </span>
                    </span>
                  ))}
              </div>
              <button
                type="button"
                onClick={onOpenTopics}
                className="text-xs font-medium text-[#737373] underline underline-offset-4 transition-colors hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
              >
                Adjust weights
              </button>
            </div>
          </header>

          <div className="space-y-10 px-6 py-7 sm:px-9">
            {/* Market Snapshot Grid */}
            {secSet.has("market_snapshot") && selectedAssets.length > 0 && (
              <section>
                <div className="mb-3 flex items-baseline justify-between border-b border-[#E5E5E5] pb-2 dark:border-[#222222]">
                  <h3 className="text-xs font-bold uppercase tracking-[0.09em] text-[#111111] dark:text-[#FAFAFA]">
                    Market Snapshot
                  </h3>
                  <span className="text-[11px] text-[#737373] dark:text-[#A3A3A3]">
                    Prior Close &rarr; 9:30 ET Open
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                  {selectedAssets.map((asset) => (
                    <div
                      key={asset.id}
                      className="rounded-xl border border-[#EFEFEF] bg-[#FAFAFA] p-3 transition-colors hover:border-[#D4D4D4] dark:border-[#222222] dark:bg-[#141414] dark:hover:border-[#383838]"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-medium text-[#525252] dark:text-[#A3A3A3]">
                          {asset.name}
                        </span>
                        {asset.positive ? (
                          <TrendingUp className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <TrendingDown className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                        )}
                      </div>
                      <div className="mt-1.5 flex items-baseline justify-between gap-2 tabular-nums">
                        <span className="font-mono text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
                          {asset.samplePrice}
                        </span>
                        <span
                          className={`font-mono text-xs font-semibold ${
                            asset.positive
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {asset.samplePct}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Economic Events */}
            {secSet.has("economic_events") && (
              <section>
                <div className="mb-3 flex items-baseline justify-between border-b border-[#E5E5E5] pb-2 dark:border-[#222222]">
                  <h3 className="text-xs font-bold uppercase tracking-[0.09em] text-[#111111] dark:text-[#FAFAFA]">
                    {profile.economic_events.title || "Economic Events"}
                  </h3>
                  <span className="text-[11px] text-[#737373] dark:text-[#A3A3A3]">
                    High-signal macro calendar
                  </span>
                </div>
                <div className="rounded-xl border border-[#EFEFEF] bg-[#FAFAFA] p-4 dark:border-[#222222] dark:bg-[#141414]">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#525252] dark:text-[#A3A3A3]">
                    {profile.geography.global >= 0.45 ? "Global Macro" : "US Macro"} · Central Banks &amp; Inflation
                  </div>
                  <p className="mt-1 font-serif text-base font-bold text-[#111111] dark:text-[#FAFAFA]">
                    Filtered for material policy decisions, CPI/PCE, jobs, GDP &amp; trade actions
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-[#525252] dark:text-[#A3A3A3]">
                    Up to {profile.economic_events.max} releases per edition (minimum score {profile.economic_events.min_score}/10). Second-tier regional surveys and routine commentary are automatically excluded.
                  </p>
                </div>
              </section>
            )}

            {/* Top Stories */}
            {secSet.has("stories") && (
              <section>
                <div className="mb-4 flex items-baseline justify-between border-b border-[#E5E5E5] pb-2 dark:border-[#222222]">
                  <h3 className="text-xs font-bold uppercase tracking-[0.09em] text-[#111111] dark:text-[#FAFAFA]">
                    Top Stories
                  </h3>
                  <span className="text-[11px] text-[#737373] tabular-nums dark:text-[#A3A3A3]">
                    {editionStories.length} of {profile.format.stories.max} weighted slots
                  </span>
                </div>

                {loadingStories && editionStories.length === 0 ? (
                  <div className="space-y-4">
                    {[1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="animate-pulse space-y-2.5 border-b border-[#EFEFEF] pb-5 dark:border-[#222222]"
                      >
                        <div className="h-3 w-36 rounded bg-[#EFEFEF] dark:bg-[#222222]" />
                        <div className="h-5 w-4/5 rounded bg-[#EFEFEF] dark:bg-[#222222]" />
                        <div className="h-4 w-full rounded bg-[#F5F5F5] dark:bg-[#1A1A1A]" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="divide-y divide-[#EFEFEF] dark:divide-[#222222]">
                    {editionStories.map((story, idx) => {
                      const weightObj = profile.topics.find(
                        (t) => t.name.toLowerCase() === story.topic.toLowerCase()
                      );
                      const weightPct = weightObj ? Math.round(weightObj.weight * 100) : null;
                      const isSaved = bookmarkedIds.has(story.id);

                      return (
                        <div key={story.id} className={idx === 0 ? "pb-6" : "py-6"}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              <span className="rounded-full bg-[#111111] px-2.5 py-0.5 font-semibold text-white dark:bg-white dark:text-[#0A0A0A]">
                                {story.topic}
                                {weightPct !== null ? ` · ${weightPct}%` : ""}
                              </span>
                              <span className="font-medium text-[#525252] dark:text-[#A3A3A3]">
                                {story.source}
                              </span>
                              <span className="text-[#A3A3A3] dark:text-[#525252]">·</span>
                              <span className="text-[#737373] dark:text-[#A3A3A3]">
                                {story.region}
                              </span>
                              <span className="text-[#A3A3A3] dark:text-[#525252]">·</span>
                              <span className="text-[#737373] tabular-nums dark:text-[#A3A3A3]">
                                {relativeTime(story.publishedAt)}
                              </span>
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onBoostTopic(story.topic)}
                                title={`Increase interest in ${story.topic}`}
                                className="inline-flex h-7 items-center gap-1 rounded-full border border-transparent px-2 text-[11px] text-[#737373] transition-colors hover:border-[#E5E5E5] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:border-[#262626] dark:hover:text-white"
                              >
                                <ThumbsUp className="h-3 w-3" />
                                <span className="hidden sm:inline">More {story.topic}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onToggleBookmark(story)}
                                title={isSaved ? "Remove bookmark" : "Save story"}
                                className={`inline-flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                                  isSaved
                                    ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                                    : "border-transparent text-[#737373] hover:border-[#E5E5E5] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:border-[#262626] dark:hover:text-white"
                                }`}
                              >
                                <Bookmark className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <h4 className="mt-2.5 font-serif text-xl font-bold leading-snug text-[#111111] dark:text-[#FAFAFA]">
                            <a
                              href={story.link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="group inline-flex items-baseline gap-1.5 hover:underline underline-offset-4"
                            >
                              <span>{story.title}</span>
                              <ArrowUpRight className="inline h-4 w-4 shrink-0 text-[#A3A3A3] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#111111] dark:group-hover:text-white" />
                            </a>
                          </h4>

                          <p className="mt-2 text-sm leading-relaxed text-[#404040] dark:text-[#D4D4D4]">
                            {story.summary}
                          </p>

                          {story.analysis && (
                            <div className="mt-3 border-l-2 border-[#111111] pl-3.5 text-sm leading-relaxed text-[#525252] dark:border-[#FAFAFA] dark:text-[#B5B5B5]">
                              <strong className="font-semibold text-[#111111] dark:text-[#FAFAFA]">
                                Analysis:{" "}
                              </strong>
                              {story.analysis}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* Stock of the Day */}
            {secSet.has("stock_of_the_day") && (
              <section>
                <div className="mb-3 flex items-baseline justify-between border-b border-[#E5E5E5] pb-2 dark:border-[#222222]">
                  <h3 className="text-xs font-bold uppercase tracking-[0.09em] text-[#111111] dark:text-[#FAFAFA]">
                    {profile.stock_of_the_day.title || "Stock of the Day"}
                  </h3>
                  <span className="text-[11px] text-[#737373] dark:text-[#A3A3A3]">
                    Leaning {(profile.stock_of_the_day.sector_preference || []).join(", ") || "Top Sectors"}
                  </span>
                </div>
                <div className="rounded-xl border border-[#EFEFEF] bg-[#FAFAFA] p-4 dark:border-[#222222] dark:bg-[#141414]">
                  <div className="flex items-center gap-2">
                    <span className="font-serif text-base font-bold text-[#111111] dark:text-[#FAFAFA]">
                      Featured Single-Stock Catalyst
                    </span>
                    <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      +6.40%
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#525252] dark:text-[#A3A3A3]">
                    Your scheduled morning edition verifies a 5-day price chart and highlights the top single-stock catalyst aligned with your sector weights, plus up to {profile.stock_of_the_day.other_movers_max} other notable movers.
                  </p>
                </div>
              </section>
            )}

            {/* Sports & Culture Corner */}
            {((secSet.has("sports") && profile.sports.teams.length > 0) ||
              (secSet.has("misc") && profile.misc_topics.length > 0)) && (
              <section className="grid gap-6 md:grid-cols-2">
                {secSet.has("sports") && profile.sports.teams.length > 0 && (
                  <div className="rounded-xl border border-[#EFEFEF] p-4 dark:border-[#222222]">
                    <h3 className="text-xs font-bold uppercase tracking-[0.09em] text-[#111111] dark:text-[#FAFAFA]">
                      Sports Desk · {profile.sports.teams.join(", ")}
                    </h3>
                    <div className="mt-3 space-y-3">
                      {sportsItems.length > 0 ? (
                        sportsItems.slice(0, 3).map((s) => (
                          <a
                            key={s.id}
                            href={s.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block group"
                          >
                            <p className="text-[11px] font-medium text-[#737373] dark:text-[#A3A3A3]">
                              {s.topic} · {s.source}
                            </p>
                            <p className="mt-0.5 text-sm font-semibold text-[#111111] group-hover:underline dark:text-[#FAFAFA]">
                              {s.title}
                            </p>
                          </a>
                        ))
                      ) : (
                        <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
                          Tracking major roster moves{profile.sports.include_game_recaps ? " and prior-day game recaps" : ""}.
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {secSet.has("misc") && profile.misc_topics.length > 0 && (
                  <div className="rounded-xl border border-[#EFEFEF] p-4 dark:border-[#222222]">
                    <h3 className="text-xs font-bold uppercase tracking-[0.09em] text-[#111111] dark:text-[#FAFAFA]">
                      Culture &amp; Interests
                    </h3>
                    <div className="mt-3 space-y-3">
                      {cultureItems.length > 0 ? (
                        cultureItems.slice(0, 3).map((s) => (
                          <a
                            key={s.id}
                            href={s.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block group"
                          >
                            <p className="text-[11px] font-medium text-[#737373] dark:text-[#A3A3A3]">
                              {s.topic} · {s.source}
                            </p>
                            <p className="mt-0.5 text-sm font-semibold text-[#111111] group-hover:underline dark:text-[#FAFAFA]">
                              {s.title}
                            </p>
                          </a>
                        ))
                      ) : (
                        <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
                          Following {profile.misc_topics.map((m) => m.name).join(", ")}.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Teaser Strip: More Stories You Might Be Interested In */}
            {moreStories.length > 0 && (
              <section className="rounded-xl border border-[#E5E5E5] bg-[#FAFAFA] p-5 dark:border-[#262626] dark:bg-[#141414]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-[#111111] dark:text-[#FAFAFA]" />
                    <h3 className="text-xs font-bold uppercase tracking-[0.09em] text-[#111111] dark:text-[#FAFAFA]">
                      More Stories Matched To Your Interests
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenMoreStories}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#111111] underline underline-offset-4 hover:opacity-75 dark:text-[#FAFAFA]"
                  >
                    <span>Explore all {moreStories.length} stories</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {moreStories.slice(0, 4).map((story) => (
                    <a
                      key={story.id}
                      href={story.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group rounded-lg border border-[#E5E5E5] bg-white p-3.5 transition-all hover:border-[#A3A3A3] dark:border-[#262626] dark:bg-[#0E0E0E] dark:hover:border-[#525252]"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-[#525252] dark:text-[#A3A3A3]">
                          {story.topic} · {story.source}
                        </span>
                        <span className="font-mono text-[10px] text-[#737373] tabular-nums dark:text-[#A3A3A3]">
                          {story.score}% match
                        </span>
                      </div>
                      <p className="mt-1.5 line-clamp-2 font-serif text-sm font-bold leading-snug text-[#111111] group-hover:underline dark:text-[#FAFAFA]">
                        {story.title}
                      </p>
                      {story.analysis && (
                        <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-[#525252] dark:text-[#A3A3A3]">
                          {story.analysis}
                        </p>
                      )}
                    </a>
                  ))}
                </div>
              </section>
            )}
          </div>
        </article>
      ) : (
        /* ================= EMAIL FORMAT VIEW ================= */
        <div className="space-y-3">
          {selectedRun && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E5E5] bg-white px-4 py-2.5 text-xs dark:border-[#262626] dark:bg-[#111111]">
              <div>
                <span className="font-semibold text-[#111111] dark:text-[#FAFAFA]">
                  {selectedRun.subject}
                </span>
                <span className="ml-2 text-[#737373] dark:text-[#A3A3A3]">
                  {new Date(selectedRun.created_at).toLocaleString()} · {selectedRun.status} ·{" "}
                  {selectedRun.word_count} words
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRunId("live")}
                className="font-medium text-[#111111] underline underline-offset-2 dark:text-[#FAFAFA]"
              >
                Back to live preview
              </button>
            </div>
          )}

          <div className="flex min-h-[760px] flex-col items-center rounded-2xl border border-[#E5E5E5] bg-[#F5F5F5] p-3 dark:border-[#262626] dark:bg-[#080808] sm:p-6">
            <div className="mb-3 flex w-full max-w-[700px] items-center justify-between text-[11px] text-[#737373] dark:text-[#A3A3A3]">
              <span className="inline-flex items-center gap-1.5">
                <Code2 className="h-3.5 w-3.5" />
                <span>Exact Gmail / Apple Mail HTML Layout</span>
              </span>
              <span className="tabular-nums">
                {emailViewport === "mobile" ? "390px Mobile" : "640px Desktop"}
              </span>
            </div>

            {loadingEmail && !activeEmailHtml ? (
              <div className="flex h-[680px] items-center justify-center gap-2 text-xs text-[#737373]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Rendering email format...</span>
              </div>
            ) : (
              <iframe
                title="Newsletter Email Format Preview"
                srcDoc={activeEmailHtml}
                className={`h-[760px] rounded-xl border border-[#E5E5E5] bg-white shadow-sm transition-all duration-200 dark:border-[#262626] ${
                  emailViewport === "mobile" ? "w-full sm:w-[390px]" : "w-full max-w-[700px]"
                }`}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
