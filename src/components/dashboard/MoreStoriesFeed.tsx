"use client";

import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  Bookmark,
  ChevronDown,
  RefreshCw,
  Search,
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
  if (!Number.isFinite(diffMs) || diffMs < 0) return "now";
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
  const [openTakeaways, setOpenTakeaways] = useState<Set<string>>(() => new Set());

  const toggleTakeaway = (storyId: string) => {
    setOpenTakeaways((prev) => {
      const next = new Set(prev);
      if (next.has(storyId)) next.delete(storyId);
      else next.add(storyId);
      return next;
    });
  };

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
    return Array.from(new Set([...ordered, ...counts.keys()])).filter(
      (name) => (counts.get(name) || 0) > 0
    );
  }, [stories, profile]);

  const displayedStories = useMemo(() => {
    const sourceList = selectedTopic === "__saved__" ? savedStories : stories;
    const q = searchQuery.trim().toLowerCase();

    const filtered = sourceList.filter((s) => {
      if (selectedTopic !== "all" && selectedTopic !== "__saved__") {
        if (s.topic.toLowerCase() !== selectedTopic.toLowerCase()) return false;
      }
      if (q) {
        const hay = `${s.title} ${s.summary} ${s.analysis || ""} ${s.source} ${s.topic}`.toLowerCase();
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

  const filterTabClass = (active: boolean) =>
    `text-xs transition-colors ${
      active
        ? "font-semibold text-[#111111] dark:text-[#FAFAFA]"
        : "text-[#8A8A8A] hover:text-[#111111] dark:text-[#737373] dark:hover:text-[#FAFAFA]"
    }`;

  return (
    <div className="space-y-10">
      {/* Open Borderless Header */}
      <div className="space-y-6">
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="font-serif text-3xl font-bold tracking-tight text-[#111111] dark:text-[#FAFAFA]">
            More stories
          </h1>
          <div className="flex items-center gap-4 text-xs text-[#737373] dark:text-[#8E8E8E]">
            <button
              type="button"
              onClick={onOpenTopics}
              className="transition-colors hover:text-[#111111] dark:hover:text-white"
            >
              Tune topics
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1 transition-colors hover:text-[#111111] disabled:opacity-40 dark:hover:text-white"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Flat Borderless Search + Sort */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A3A3A3]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search stories..."
              className="h-10 w-full rounded-full border-0 bg-[#F4F4F4] pl-9 pr-8 text-sm text-[#111111] placeholder:text-[#8A8A8A] transition-colors focus:bg-[#EDEDED] focus:outline-none dark:bg-[#171717] dark:text-[#FAFAFA] dark:placeholder:text-[#737373] dark:focus:bg-[#1F1F1F]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8A8A8A] hover:text-[#111111] dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 self-start text-xs sm:self-center">
            <button
              type="button"
              onClick={() => setSortBy("match")}
              className={filterTabClass(sortBy === "match")}
            >
              Best match
            </button>
            <span className="text-[#D4D4D4] dark:text-[#333333]">·</span>
            <button
              type="button"
              onClick={() => setSortBy("recent")}
              className={filterTabClass(sortBy === "recent")}
            >
              Recent
            </button>
          </div>
        </div>

        {/* Borderless Text Filter Bar — zero pill boxes */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-[#F0F0F0] pb-4 dark:border-[#1A1A1A]">
          <button
            type="button"
            onClick={() => setSelectedTopic("all")}
            className={filterTabClass(selectedTopic === "all")}
          >
            All
          </button>
          {topicFilters.map((topic) => (
            <button
              key={topic}
              type="button"
              onClick={() => setSelectedTopic(topic)}
              className={filterTabClass(selectedTopic.toLowerCase() === topic.toLowerCase())}
            >
              {topic}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSelectedTopic("__saved__")}
            className={filterTabClass(selectedTopic === "__saved__")}
          >
            Saved{savedStories.length > 0 ? ` (${savedStories.length})` : ""}
          </button>
        </div>
      </div>

      {/* Pure Editorial Reading Stream — zero boxes, zero left stripes */}
      {loading && stories.length === 0 ? (
        <div className="space-y-10">
          {[1, 2, 3].map((n) => (
            <div key={n} className="animate-pulse space-y-3">
              <div className="h-3 w-36 bg-[#F2F2F2] dark:bg-[#1A1A1A]" />
              <div className="h-6 w-4/5 bg-[#F2F2F2] dark:bg-[#1A1A1A]" />
              <div className="h-4 w-full bg-[#F7F7F7] dark:bg-[#141414]" />
            </div>
          ))}
        </div>
      ) : displayedStories.length === 0 ? (
        <div className="py-12 text-center">
          <p className="font-serif text-lg font-bold text-[#111111] dark:text-[#FAFAFA]">
            {selectedTopic === "__saved__" ? "No saved stories yet" : "No matching stories"}
          </p>
          <p className="mt-1 text-xs text-[#8A8A8A] dark:text-[#737373]">
            {selectedTopic === "__saved__"
              ? "Bookmark any story to keep it here."
              : "Try clearing your search or adding more topics."}
          </p>
        </div>
      ) : (
        <div className="space-y-10">
          {displayedStories.map((story) => {
            const isSaved = bookmarkedIds.has(story.id);
            const isBoosted = boostedSet.has(story.topic.toLowerCase());

            return (
              <article key={story.id} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[#8A8A8A] dark:text-[#737373]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-sans font-medium text-[#111111] dark:text-[#E5E5E5]">
                      {story.topic}
                    </span>
                    <span>·</span>
                    <span>{story.source}</span>
                    <span>·</span>
                    <span className="tabular-nums">{relativeTime(story.publishedAt)}</span>
                  </div>
                  <span className="shrink-0 tabular-nums">{story.score}%</span>
                </div>

                <h2 className="font-serif text-lg font-bold leading-snug tracking-tight text-[#111111] dark:text-[#FAFAFA] sm:text-xl">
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

                <p className="text-sm leading-[1.68] text-[#3A3A3A] dark:text-[#CCCCCC]">
                  {story.summary}
                </p>

                {story.analysis && (() => {
                  const isOpen = openTakeaways.has(story.id);
                  return (
                    <div className="pt-0.5">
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
                        <p className="animate-step-forward mt-2.5 border-l-2 border-[#E5E5E5] pl-3.5 text-sm leading-[1.68] text-[#3A3A3A] dark:border-[#2A2A2A] dark:text-[#CCCCCC]">
                          {story.analysis}
                        </p>
                      )}
                    </div>
                  );
                })()}

                <div className="flex items-center gap-5 pt-1 text-xs text-[#8A8A8A] dark:text-[#737373]">
                  <button
                    type="button"
                    onClick={() => onBoostTopic(story.topic)}
                    className={`inline-flex items-center gap-1.5 transition-colors hover:text-[#111111] dark:hover:text-[#FAFAFA] ${
                      isBoosted ? "font-medium text-[#111111] dark:text-[#FAFAFA]" : ""
                    }`}
                  >
                    <ThumbsUp className="h-3.5 w-3.5" />
                    <span>More like this</span>
                  </button>

                  {selectedTopic !== "__saved__" && (
                    <button
                      type="button"
                      onClick={() => onDismissStory(story)}
                      className="inline-flex items-center gap-1.5 transition-colors hover:text-[#111111] dark:hover:text-[#FAFAFA]"
                    >
                      <ThumbsDown className="h-3.5 w-3.5" />
                      <span>Less</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onToggleBookmark(story)}
                    className={`inline-flex items-center gap-1.5 transition-colors hover:text-[#111111] dark:hover:text-[#FAFAFA] ${
                      isSaved ? "font-medium text-[#111111] dark:text-[#FAFAFA]" : ""
                    }`}
                  >
                    <Bookmark
                      className="h-3.5 w-3.5"
                      fill={isSaved ? "currentColor" : "none"}
                    />
                    <span>{isSaved ? "Saved" : "Save"}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
