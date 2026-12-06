"use client";

import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  Bookmark,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import type { NewsletterProfile, StoryItem } from "@/lib/types";

interface MoreStoriesFeedProps {
  profile: NewsletterProfile;
  stories: StoryItem[];
  savedStories: StoryItem[];
  loading: boolean;
  liveSourceCount: number;
  feedMode: "live" | "mixed" | "curated";
  aiCurated?: boolean;
  filteredOutCount?: number;
  boostedTopics: string[];
  bookmarkedIds: Set<string>;
  onToggleBookmark: (story: StoryItem) => void;
  onBoostTopic: (topicName: string) => void;
  onDismissStory: (story: StoryItem) => void;
  onRefresh: () => void;
  onOpenTopics: () => void;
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

export function MoreStoriesFeed({
  profile,
  stories,
  savedStories,
  loading,
  liveSourceCount,
  feedMode,
  aiCurated,
  filteredOutCount,
  boostedTopics,
  bookmarkedIds,
  onToggleBookmark,
  onBoostTopic,
  onDismissStory,
  onRefresh,
  onOpenTopics,
}: MoreStoriesFeedProps) {
  const [selectedTopic, setSelectedTopic] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<"match" | "recent">("match");

  const topicFilters = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of stories) {
      counts.set(s.topic, (counts.get(s.topic) || 0) + 1);
    }
    const ordered = [
      ...[...profile.topics].sort((a, b) => b.weight - a.weight).map((t) => t.name),
      ...profile.misc_topics.map((m) => m.name),
      ...profile.sports.teams,
    ];
    const unique = Array.from(new Set([...ordered, ...counts.keys()]));
    return unique
      .map((name) => ({
        name,
        count: counts.get(name) || 0,
        weight: profile.topics.find((t) => t.name.toLowerCase() === name.toLowerCase())?.weight,
      }))
      .filter((t) => t.count > 0);
  }, [stories, profile]);

  const displayedStories = useMemo(() => {
    const sourceList = selectedTopic === "__saved__" ? savedStories : stories;
    const q = searchQuery.trim().toLowerCase();

    const filtered = sourceList.filter((s) => {
      if (selectedTopic !== "all" && selectedTopic !== "__saved__") {
        if (s.topic.toLowerCase() !== selectedTopic.toLowerCase()) return false;
      }
      if (q) {
        const hay = `${s.title} ${s.summary} ${s.source} ${s.topic}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === "recent") {
        return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
      }
      return b.score - a.score;
    });
  }, [stories, savedStories, selectedTopic, searchQuery, sortBy]);

  const boostedSet = new Set(boostedTopics.map((t) => t.toLowerCase()));

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="rounded-2xl border border-[#E5E5E5] bg-[#FAFAFA] p-5 dark:border-[#262626] dark:bg-[#111111]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3]">
              <Sparkles className="h-3.5 w-3.5 text-[#111111] dark:text-[#FAFAFA]" />
              <span>Personalized Discovery</span>
              <span>·</span>
              <span>
                {feedMode === "curated"
                  ? "Curated Picks"
                  : `Live from ${liveSourceCount} feeds`}
              </span>
              {aiCurated && (
                <>
                  <span>·</span>
                  <span className="text-[#111111] dark:text-[#FAFAFA]">
                    Editorial Filter Active
                    {filteredOutCount && filteredOutCount > 0
                      ? ` (${filteredOutCount} filtered out)`
                      : ""}
                  </span>
                </>
              )}
            </div>
            <h2 className="mt-1 font-serif text-2xl font-bold tracking-tight text-[#111111] dark:text-[#FAFAFA]">
              More Stories You&apos;d Be Interested In
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#525252] dark:text-[#A3A3A3]">
              Beyond your core {profile.format.stories.max}-story daily email—ranked by your topic weights, focus keywords, and {Math.round(profile.geography.us * 100)}/{Math.round(profile.geography.global * 100)} US/Global mix.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenTopics}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E5E5E5] bg-white px-3.5 text-xs font-medium text-[#404040] transition-colors hover:border-[#A3A3A3] hover:text-[#111111] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#D4D4D4] dark:hover:border-[#525252]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Tune Interests</span>
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#111111] bg-[#111111] px-3.5 text-xs font-medium text-white transition-all hover:opacity-90 disabled:opacity-50 dark:border-white dark:bg-white dark:text-[#0A0A0A]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Search + Sort Row */}
        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#737373]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter stories by company, keyword, or outlet..."
              className="h-10 w-full rounded-full border border-[#D4D4D4] bg-white pl-10 pr-9 text-sm text-[#111111] placeholder:text-[#737373] focus:border-[#111111] focus:outline-none dark:border-[#2E2E2E] dark:bg-[#0A0A0A] dark:text-[#FAFAFA] dark:focus:border-white"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#737373] hover:text-[#111111] dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="inline-flex self-start rounded-full border border-[#E5E5E5] bg-white p-0.5 dark:border-[#262626] dark:bg-[#0A0A0A]">
            <button
              type="button"
              onClick={() => setSortBy("match")}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                sortBy === "match"
                  ? "bg-[#111111] text-white dark:bg-white dark:text-[#0A0A0A]"
                  : "text-[#737373] hover:text-[#111111] dark:text-[#A3A3A3]"
              }`}
            >
              Best Match
            </button>
            <button
              type="button"
              onClick={() => setSortBy("recent")}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                sortBy === "recent"
                  ? "bg-[#111111] text-white dark:bg-white dark:text-[#0A0A0A]"
                  : "text-[#737373] hover:text-[#111111] dark:text-[#A3A3A3]"
              }`}
            >
              Most Recent
            </button>
          </div>
        </div>

        {/* Topic Filter Pills */}
        <div className="mt-3.5 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedTopic("all")}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-all ${
              selectedTopic === "all"
                ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                : "border-[#E5E5E5] bg-white text-[#525252] hover:border-[#A3A3A3] hover:text-[#111111] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#D4D4D4]"
            }`}
          >
            <span>All Recommended</span>
            <span className="font-mono text-[10px] opacity-75 tabular-nums">{stories.length}</span>
          </button>

          {topicFilters.map((t) => {
            const active = selectedTopic.toLowerCase() === t.name.toLowerCase();
            return (
              <button
                key={t.name}
                type="button"
                onClick={() => setSelectedTopic(t.name)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                  active
                    ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                    : "border-[#E5E5E5] bg-white text-[#525252] hover:border-[#A3A3A3] hover:text-[#111111] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#D4D4D4]"
                }`}
              >
                <span>{t.name}</span>
                {t.weight !== undefined && (
                  <span className="font-mono text-[10px] opacity-70 tabular-nums">
                    {Math.round(t.weight * 100)}%
                  </span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setSelectedTopic("__saved__")}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-all ${
              selectedTopic === "__saved__"
                ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                : "border-[#E5E5E5] bg-white text-[#525252] hover:border-[#A3A3A3] hover:text-[#111111] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#D4D4D4]"
            }`}
          >
            <Bookmark className="h-3 w-3" />
            <span>Saved</span>
            <span className="font-mono text-[10px] opacity-75 tabular-nums">
              {savedStories.length}
            </span>
          </button>
        </div>
      </div>

      {/* Story Cards Grid */}
      {loading && stories.length === 0 ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="animate-pulse rounded-2xl border border-[#E5E5E5] bg-white p-5 dark:border-[#262626] dark:bg-[#0E0E0E]"
            >
              <div className="h-3 w-32 rounded bg-[#EFEFEF] dark:bg-[#222222]" />
              <div className="mt-3 h-5 w-full rounded bg-[#EFEFEF] dark:bg-[#222222]" />
              <div className="mt-2 h-5 w-2/3 rounded bg-[#EFEFEF] dark:bg-[#222222]" />
              <div className="mt-3 h-12 w-full rounded bg-[#F5F5F5] dark:bg-[#1A1A1A]" />
            </div>
          ))}
        </div>
      ) : displayedStories.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D4D4D4] px-6 py-12 text-center dark:border-[#333333]">
          <p className="font-serif text-lg font-bold text-[#111111] dark:text-[#FAFAFA]">
            {selectedTopic === "__saved__"
              ? "No saved stories yet"
              : "No matching stories found"}
          </p>
          <p className="mt-1 text-xs text-[#737373] dark:text-[#A3A3A3]">
            {selectedTopic === "__saved__"
              ? "Bookmark any story from Today's Edition or More Stories to keep it in your reading list."
              : "Try clearing your search filter or adding more topics in Topics & Weights."}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {displayedStories.map((story) => {
            const isSaved = bookmarkedIds.has(story.id);
            const isBoosted = boostedSet.has(story.topic.toLowerCase());

            return (
              <article
                key={story.id}
                className="flex flex-col justify-between rounded-2xl border border-[#E5E5E5] bg-white p-5 transition-all hover:border-[#A3A3A3] dark:border-[#262626] dark:bg-[#0E0E0E] dark:hover:border-[#4A4A4A]"
              >
                <div>
                  {/* Meta Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="rounded-full bg-[#F5F5F5] px-2.5 py-0.5 font-semibold text-[#111111] dark:bg-[#1E1E1E] dark:text-[#FAFAFA]">
                        {story.topic}
                      </span>
                      <span className="font-medium text-[#525252] dark:text-[#A3A3A3]">
                        {story.source}
                      </span>
                      <span className="text-[#A3A3A3] dark:text-[#525252]">·</span>
                      <span className="text-[#737373] tabular-nums dark:text-[#A3A3A3]">
                        {relativeTime(story.publishedAt)}
                      </span>
                    </div>

                    <span className="inline-flex items-center gap-1 rounded-full border border-[#E5E5E5] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#404040] tabular-nums dark:border-[#2A2A2A] dark:text-[#D4D4D4]">
                      {story.score}% match
                    </span>
                  </div>

                  {/* Headline */}
                  <h3 className="mt-3 font-serif text-lg font-bold leading-snug text-[#111111] dark:text-[#FAFAFA]">
                    <a
                      href={story.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group inline-flex items-baseline gap-1 hover:underline underline-offset-4"
                    >
                      <span>{story.title}</span>
                      <ArrowUpRight className="inline h-3.5 w-3.5 shrink-0 text-[#A3A3A3] group-hover:text-[#111111] dark:group-hover:text-white" />
                    </a>
                  </h3>

                  {/* Summary */}
                  <p className="mt-2 text-sm leading-relaxed text-[#404040] dark:text-[#D4D4D4]">
                    {story.summary}
                  </p>

                  {/* Editorial Insight / Slight Analysis */}
                  {story.analysis && (
                    <div className="mt-3 border-l-2 border-[#111111] pl-3 text-xs leading-relaxed text-[#525252] dark:border-[#FAFAFA] dark:text-[#B5B5B5]">
                      <strong className="font-semibold text-[#111111] dark:text-[#FAFAFA]">
                        Insight:{" "}
                      </strong>
                      {story.analysis}
                    </div>
                  )}

                  {/* Match Reasons */}
                  {story.matchReasons.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {story.matchReasons.map((reason) => (
                        <span
                          key={reason}
                          className="rounded border border-[#EFEFEF] bg-[#FAFAFA] px-2 py-0.5 text-[10px] text-[#737373] dark:border-[#222222] dark:bg-[#161616] dark:text-[#A3A3A3]"
                        >
                          {reason}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Action Footer */}
                <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#EFEFEF] pt-3 dark:border-[#222222]">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onBoostTopic(story.topic)}
                      className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
                        isBoosted
                          ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                          : "border-[#E5E5E5] text-[#525252] hover:border-[#111111] hover:text-[#111111] dark:border-[#262626] dark:text-[#A3A3A3] dark:hover:border-white dark:hover:text-white"
                      }`}
                    >
                      <ThumbsUp className="h-3 w-3" />
                      <span>More like this</span>
                    </button>

                    {selectedTopic !== "__saved__" && (
                      <button
                        type="button"
                        onClick={() => onDismissStory(story)}
                        title="Show less like this"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#E5E5E5] text-[#737373] transition-colors hover:border-[#111111] hover:text-[#111111] dark:border-[#262626] dark:text-[#A3A3A3] dark:hover:border-white dark:hover:text-white"
                      >
                        <ThumbsDown className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onToggleBookmark(story)}
                      title={isSaved ? "Remove from Saved" : "Save for later"}
                      className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
                        isSaved
                          ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                          : "border-[#E5E5E5] text-[#525252] hover:border-[#111111] hover:text-[#111111] dark:border-[#262626] dark:text-[#A3A3A3] dark:hover:border-white dark:hover:text-white"
                      }`}
                    >
                      <Bookmark className="h-3 w-3" />
                      <span>{isSaved ? "Saved" : "Save"}</span>
                    </button>

                    <a
                      href={story.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-7 items-center gap-1 rounded-full border border-[#E5E5E5] px-2.5 text-[11px] font-medium text-[#111111] transition-colors hover:bg-[#111111] hover:text-white dark:border-[#262626] dark:text-[#FAFAFA] dark:hover:bg-white dark:hover:text-[#0A0A0A]"
                    >
                      <span>Read</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
