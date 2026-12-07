"use client";

import { useMemo, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronDown,
  Copy,
  Download,
  Loader2,
  RefreshCw,
  Send,
  ThumbsUp,
} from "lucide-react";
import { MARKET_ASSETS } from "@/lib/catalog";
import { applyPreviewTheme, useSiteTheme } from "@/lib/emailPreviewTheme";
import type { DigestRunRecord, NewsletterProfile, StoryItem } from "@/lib/types";

interface EditionReaderProps {
  profile: NewsletterProfile;
  editionStories: StoryItem[];
  miscStories: StoryItem[];
  moreStories: StoryItem[];
  emailHtml: string;
  loadingStories: boolean;
  loadingEmail: boolean;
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
  if (!Number.isFinite(diffMs) || diffMs < 0) return "now";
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
  const [openTakeaways, setOpenTakeaways] = useState<Set<string>>(() => new Set());
  const siteTheme = useSiteTheme();

  const toggleTakeaway = (storyId: string) => {
    setOpenTakeaways((prev) => {
      const next = new Set(prev);
      if (next.has(storyId)) next.delete(storyId);
      else next.add(storyId);
      return next;
    });
  };

  const selectedRun = useMemo(
    () => (selectedRunId === "live" ? null : runs.find((r) => r.id === selectedRunId) || null),
    [runs, selectedRunId]
  );

  const activeEmailHtml = selectedRun?.html_content || emailHtml;
  const themedEmailHtml = useMemo(
    () => applyPreviewTheme(activeEmailHtml, siteTheme),
    [activeEmailHtml, siteTheme]
  );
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
  }).format(new Date());

  const extraLiveItems = useMemo(
    () =>
      miscStories.filter(
        (s) =>
          (s.category === "sports" && secSet.has("sports")) ||
          (s.category === "misc" && secSet.has("misc"))
      ),
    [miscStories, secSet]
  );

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

  const ghostAction =
    "inline-flex items-center gap-1.5 text-xs text-[#737373] transition-colors hover:text-[#111111] disabled:opacity-40 dark:text-[#8E8E8E] dark:hover:text-[#FAFAFA]";

  return (
    <div className="space-y-10">
      {/* Quiet Borderless Inline Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-5">
          {(["web", "email"] as const).map((mode) => {
            const active = viewMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setViewMode(mode);
                  if (mode === "web" && selectedRun) setSelectedRunId("live");
                }}
                className={`text-xs transition-colors ${
                  active
                    ? "font-semibold text-[#111111] dark:text-[#FAFAFA]"
                    : "text-[#8A8A8A] hover:text-[#111111] dark:text-[#737373] dark:hover:text-[#FAFAFA]"
                }`}
              >
                {mode === "web" ? "Web edition" : "Email format"}
              </button>
            );
          })}

          {runs.length > 0 && (
            <select
              value={selectedRunId}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedRunId(next);
                if (next !== "live") setViewMode("email");
              }}
              aria-label="Select edition"
              className="bg-transparent text-xs text-[#737373] focus:outline-none hover:text-[#111111] dark:text-[#8E8E8E] dark:hover:text-white"
            >
              <option value="live" className="bg-white text-[#111111] dark:bg-[#111111] dark:text-[#FAFAFA]">
                Today
              </option>
              {runs.map((r) => (
                <option
                  key={r.id}
                  value={r.id}
                  className="bg-white text-[#111111] dark:bg-[#111111] dark:text-[#FAFAFA]"
                >
                  {new Date(r.created_at).toLocaleDateString()} — {r.subject.slice(0, 28)}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4">
          {viewMode === "email" ? (
            <>
              <button
                type="button"
                onClick={() =>
                  setEmailViewport((v) => (v === "desktop" ? "mobile" : "desktop"))
                }
                className={`${ghostAction} hidden sm:inline-flex`}
              >
                {emailViewport === "desktop" ? "Mobile" : "Desktop"}
              </button>
              <button type="button" onClick={handleCopyHtml} className={ghostAction}>
                {copiedHtml ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedHtml ? "Copied" : "Copy HTML"}</span>
              </button>
              <button type="button" onClick={handleDownloadHtml} className={ghostAction}>
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Download</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onRefreshStories}
              disabled={loadingStories}
              className={ghostAction}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingStories ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          )}

          {hasSubscriberToken && onSendSample && (
            <button
              type="button"
              onClick={onSendSample}
              disabled={sendingSample}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#111111] transition-opacity hover:opacity-70 disabled:opacity-40 dark:text-[#FAFAFA]"
            >
              {sendingSample ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>Email me</span>
            </button>
          )}
        </div>
      </div>

      {/* ================= WEB EDITION (PURE TYPOGRAPHY ON CANVAS — ZERO BOXES) ================= */}
      {viewMode === "web" ? (
        <article className="space-y-12">
          {/* Masthead */}
          <header className="space-y-3">
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
              {todayLabel} · {profile.format.target_read_minutes} min ·{" "}
              {Math.round(profile.geography.us * 100)}% US /{" "}
              {Math.round(profile.geography.global * 100)}% Global
            </p>
            <h1 className="font-serif text-3xl font-bold tracking-tight text-[#111111] dark:text-[#FAFAFA] sm:text-4xl">
              {profile.newsletter_title || "Daily Briefing"}
            </h1>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#737373] dark:text-[#8E8E8E]">
              <span className="tabular-nums">
                {[...profile.topics]
                  .sort((a, b) => b.weight - a.weight)
                  .map((t) => `${t.name} ${Math.round(t.weight * 100)}%`)
                  .join("  ·  ")}
              </span>
              <button
                type="button"
                onClick={onOpenTopics}
                className="transition-colors hover:text-[#111111] dark:hover:text-[#FAFAFA]"
              >
                Adjust weights →
              </button>
            </div>
          </header>

          {/* Markets Inline Ticker — pure typography, zero boxes */}
          {secSet.has("market_snapshot") && selectedAssets.length > 0 && (
            <section className="flex flex-wrap gap-x-8 gap-y-3 border-y border-[#F0F0F0] py-5 dark:border-[#1A1A1A]">
              {selectedAssets.map((asset) => (
                <div key={asset.id}>
                  <div className="text-[11px] text-[#8A8A8A] dark:text-[#737373]">
                    {asset.name}
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-2 tabular-nums">
                    <span className="font-mono text-sm font-medium text-[#111111] dark:text-[#FAFAFA]">
                      {asset.samplePrice}
                    </span>
                    <span
                      className={`font-mono text-xs ${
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
            </section>
          )}

          {/* Top Stories Stream — zero boxes, zero left accent stripes */}
          {secSet.has("stories") && (
            <section>
              {loadingStories && editionStories.length === 0 ? (
                <div className="space-y-10">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="animate-pulse space-y-3">
                      <div className="h-3 w-32 bg-[#F2F2F2] dark:bg-[#1A1A1A]" />
                      <div className="h-6 w-4/5 bg-[#F2F2F2] dark:bg-[#1A1A1A]" />
                      <div className="h-4 w-full bg-[#F7F7F7] dark:bg-[#141414]" />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-10">
                  {editionStories.map((story) => {
                    const isSaved = bookmarkedIds.has(story.id);
                    return (
                      <div key={story.id} className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs text-[#8A8A8A] dark:text-[#737373]">
                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                            <span className="font-sans font-medium text-[#111111] dark:text-[#E5E5E5]">
                              {story.topic}
                            </span>
                            <span>·</span>
                            <span>{story.source}</span>
                            <span>·</span>
                            <span className="tabular-nums">{relativeTime(story.publishedAt)}</span>
                          </div>

                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => onBoostTopic(story.topic)}
                              title={`More ${story.topic}`}
                              className="text-[#A3A3A3] transition-colors hover:text-[#111111] dark:text-[#666666] dark:hover:text-[#FAFAFA]"
                            >
                              <ThumbsUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onToggleBookmark(story)}
                              title={isSaved ? "Remove bookmark" : "Save story"}
                              className={`transition-colors ${
                                isSaved
                                  ? "text-[#111111] dark:text-[#FAFAFA]"
                                  : "text-[#A3A3A3] hover:text-[#111111] dark:text-[#666666] dark:hover:text-[#FAFAFA]"
                              }`}
                            >
                              <Bookmark
                                className="h-3.5 w-3.5"
                                fill={isSaved ? "currentColor" : "none"}
                              />
                            </button>
                          </div>
                        </div>

                        <h2 className="font-serif text-xl font-bold leading-snug tracking-tight text-[#111111] dark:text-[#FAFAFA] sm:text-[23px]">
                          <a
                            href={story.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="group inline hover:underline underline-offset-4"
                          >
                            <span>{story.title}</span>
                            <ArrowUpRight className="ml-1 inline h-4 w-4 text-[#B5B5B5] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#111111] dark:text-[#555555] dark:group-hover:text-[#FAFAFA]" />
                          </a>
                        </h2>

                        <p className="text-[15px] leading-[1.68] text-[#3A3A3A] dark:text-[#CCCCCC]">
                          {story.summary}
                        </p>

                        {story.analysis && (() => {
                          const isOpen = openTakeaways.has(story.id);
                          return (
                            <div className="pt-1">
                              <button
                                type="button"
                                onClick={() => toggleTakeaway(story.id)}
                                aria-expanded={isOpen}
                                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E5E5E5] bg-[#FAFAFA] px-3 py-1 text-xs font-medium text-[#525252] transition-colors hover:border-[#CFCFCF] hover:text-[#111111] dark:border-[#262626] dark:bg-[#141414] dark:text-[#A3A3A3] dark:hover:border-[#404040] dark:hover:text-[#FAFAFA]"
                              >
                                <span>Takeaway</span>
                                <ChevronDown
                                  className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
                                    isOpen ? "rotate-180" : ""
                                  }`}
                                />
                              </button>
                              {isOpen && (
                                <p className="animate-step-forward mt-3 border-l-2 border-[#E5E5E5] pl-3.5 text-[15px] leading-[1.68] text-[#3A3A3A] dark:border-[#2A2A2A] dark:text-[#CCCCCC]">
                                  {story.analysis}
                                </p>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* Live Sports / Culture Items */}
          {extraLiveItems.length > 0 && (
            <section className="space-y-5 border-t border-[#F0F0F0] pt-10 dark:border-[#1A1A1A]">
              <h3 className="font-mono text-[11px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
                Sports &amp; culture
              </h3>
              <div className="space-y-5">
                {extraLiveItems.slice(0, 4).map((item) => (
                  <a
                    key={item.id}
                    href={item.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group block space-y-1"
                  >
                    <p className="font-mono text-[11px] text-[#8A8A8A] dark:text-[#737373]">
                      {item.topic} · {item.source}
                    </p>
                    <p className="font-serif text-base font-bold text-[#111111] group-hover:underline underline-offset-4 dark:text-[#FAFAFA]">
                      {item.title}
                    </p>
                  </a>
                ))}
              </div>
            </section>
          )}

          {/* More For You — pure typography */}
          {moreStories.length > 0 && (
            <section className="space-y-6 border-t border-[#F0F0F0] pt-10 dark:border-[#1A1A1A]">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-mono text-[11px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
                  More for you
                </h3>
                <button
                  type="button"
                  onClick={onOpenMoreStories}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#111111] transition-opacity hover:opacity-70 dark:text-[#FAFAFA]"
                >
                  <span>All {moreStories.length}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="space-y-6">
                {moreStories.slice(0, 4).map((story) => (
                  <a
                    key={story.id}
                    href={story.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group block space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[#8A8A8A] dark:text-[#737373]">
                      <span>
                        {story.topic} · {story.source}
                      </span>
                      <span className="tabular-nums">{story.score}%</span>
                    </div>
                    <p className="font-serif text-base font-bold leading-snug text-[#111111] group-hover:underline underline-offset-4 dark:text-[#FAFAFA]">
                      {story.title}
                    </p>
                    {story.analysis && (
                      <p className="line-clamp-2 text-xs leading-relaxed text-[#737373] dark:text-[#8E8E8E]">
                        {story.analysis}
                      </p>
                    )}
                  </a>
                ))}
              </div>
            </section>
          )}
        </article>
      ) : (
        /* ================= EMAIL FORMAT VIEW ================= */
        <div className="space-y-4">
          {selectedRun && (
            <div className="flex items-center justify-between gap-2 text-xs text-[#737373] dark:text-[#8E8E8E]">
              <span>
                {selectedRun.subject} · {new Date(selectedRun.created_at).toLocaleDateString()}
              </span>
              <button
                type="button"
                onClick={() => setSelectedRunId("live")}
                className="text-[#111111] underline underline-offset-2 dark:text-[#FAFAFA]"
              >
                Back to today
              </button>
            </div>
          )}

          <div className="flex justify-center">
            {loadingEmail && !activeEmailHtml ? (
              <div className="flex h-[680px] items-center justify-center gap-2 text-xs text-[#737373]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Rendering email...</span>
              </div>
            ) : (
              <iframe
                title="Newsletter Email Format"
                srcDoc={themedEmailHtml}
                className={`h-[800px] border-0 bg-transparent transition-all duration-200 ${
                  emailViewport === "mobile" ? "w-full sm:w-[390px]" : "w-full"
                }`}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
