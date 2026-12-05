"use client";

import { Eye } from "lucide-react";
import { MARKET_ASSETS, TOPIC_CATALOG } from "@/lib/catalog";
import type { NewsletterProfile } from "@/lib/types";

interface LiveEditionPreviewProps {
  profile: NewsletterProfile;
  onOpenFullPreview: () => void;
}

const STANDARD_TOPIC_NAMES = new Set(TOPIC_CATALOG.map((t) => t.name.toLowerCase()));

export function LiveEditionPreview({
  profile,
  onOpenFullPreview,
}: LiveEditionPreviewProps) {
  const selectedAssets = [...profile.markets.indexes, ...profile.markets.commodities]
    .map((id) => MARKET_ASSETS.find((a) => a.id === id))
    .filter((a): a is NonNullable<typeof a> => Boolean(a));

  const hasMarketSnapshot =
    profile.format.sections.includes("market_snapshot") && selectedAssets.length > 0;
  const hasEconomicEvents = profile.format.sections.includes("economic_events");
  const hasStockOfTheDay = profile.format.sections.includes("stock_of_the_day");

  const todayLabel = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date());

  return (
    <div className="rounded-lg border border-[#E5E5E5] bg-[#FAFAFA] p-4 dark:border-[#262626] dark:bg-[#111111]">
      {/* Subtle panel header */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3]">
          Live Edition Preview
        </span>
        <button
          type="button"
          onClick={onOpenFullPreview}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E5E5] bg-white px-2.5 py-1 text-xs font-medium text-[#111111] transition-colors hover:border-[#A3A3A3] hover:bg-[#F5F5F5] dark:border-[#262626] dark:bg-[#181818] dark:text-[#FAFAFA] dark:hover:border-[#525252]"
        >
          <Eye className="h-3.5 w-3.5" />
          <span>Full Email</span>
        </button>
      </div>

      {/* Authentic Email Frame */}
      <div className="overflow-hidden rounded-md border border-[#E5E5E5] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] dark:border-[#262626] dark:bg-[#0A0A0A]">
        {/* Email Metadata Strip */}
        <div className="border-b border-[#F0F0F0] bg-[#FAFAFA] px-4 py-2.5 text-[11px] text-[#737373] dark:border-[#1F1F1F] dark:bg-[#141414] dark:text-[#A3A3A3]">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-medium text-[#111111] dark:text-[#FAFAFA]">
              {profile.newsletter_title || "Daily Briefing"}
            </span>
            <span className="shrink-0 tabular-nums">{todayLabel}</span>
          </div>
          <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px]">
            <span className="truncate">
              To: {profile.user.email || "you@example.com"}
            </span>
            <span className="shrink-0 tabular-nums">
              {profile.delivery.weekdays_only ? "Weekdays" : "Daily"} · {profile.delivery.time_et} ET
            </span>
          </div>
        </div>

        {/* Newsletter Masthead */}
        <div className="px-4 py-4 space-y-4">
          <div className="border-b-2 border-[#111111] pb-2.5 dark:border-[#FAFAFA]">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-serif text-lg font-bold tracking-tight text-[#111111] dark:text-[#FAFAFA] truncate">
                {profile.newsletter_title || "Daily Briefing"}
              </h3>
              <span className="shrink-0 text-[10px] font-medium uppercase tracking-wider text-[#737373] dark:text-[#A3A3A3] tabular-nums">
                ~{profile.format.target_read_minutes} min
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-[#737373] dark:text-[#A3A3A3] tabular-nums">
              {Math.round(profile.geography.us * 100)}% US ·{" "}
              {Math.round(profile.geography.global * 100)}% Global ·{" "}
              {profile.format.stories.max} core stories
            </p>
          </div>

          {/* Market Snapshot Strip */}
          {hasMarketSnapshot && (
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3]">
                Market Snapshot
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {selectedAssets.slice(0, 6).map((asset) => (
                  <div
                    key={asset.id}
                    className="flex items-center justify-between rounded border border-[#EFEFEF] bg-[#FAFAFA] px-2 py-1.5 text-[11px] dark:border-[#1F1F1F] dark:bg-[#141414]"
                  >
                    <span className="truncate font-medium text-[#111111] dark:text-[#E5E5E5] pr-1">
                      {asset.name}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-[#525252] dark:text-[#A3A3A3] tabular-nums">
                      {asset.samplePct}
                    </span>
                  </div>
                ))}
              </div>
              {selectedAssets.length > 6 && (
                <p className="mt-1 text-[10px] text-[#737373] dark:text-[#737373] tabular-nums">
                  +{selectedAssets.length - 6} more tracked benchmarks
                </p>
              )}
            </div>
          )}

          {/* Coverage Allocation */}
          <div>
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3]">
              Coverage Mix
            </p>
            <div className="space-y-2">
              {profile.topics.map((topic) => {
                const pct = Math.round(topic.weight * 100);
                const isCustom = !STANDARD_TOPIC_NAMES.has(topic.name.toLowerCase());
                return (
                  <div key={topic.name}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 font-medium text-[#111111] dark:text-[#FAFAFA] truncate">
                        <span className="truncate">{topic.name}</span>
                        {isCustom && (
                          <span className="shrink-0 rounded border border-[#D4D4D4] px-1 py-0 text-[9px] font-semibold uppercase tracking-wide text-[#525252] dark:border-[#404040] dark:text-[#A3A3A3]">
                            Custom
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-[#525252] dark:text-[#A3A3A3] tabular-nums">
                        {pct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EFEFEF] dark:bg-[#1F1F1F]">
                      <div
                        className="h-full rounded-full bg-[#111111] transition-all duration-200 dark:bg-[#FAFAFA]"
                        style={{ width: `${Math.min(100, Math.max(4, pct))}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Included Editorial Modules */}
          <div className="border-t border-[#EFEFEF] pt-3 dark:border-[#1F1F1F]">
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3]">
              Included Sections
            </p>
            <div className="flex flex-wrap gap-1.5">
              {hasEconomicEvents && (
                <span className="rounded bg-[#F5F5F5] px-2 py-0.5 text-[11px] text-[#404040] dark:bg-[#1A1A1A] dark:text-[#D4D4D4]">
                  Economic Events
                </span>
              )}
              {hasStockOfTheDay && (
                <span className="rounded bg-[#F5F5F5] px-2 py-0.5 text-[11px] text-[#404040] dark:bg-[#1A1A1A] dark:text-[#D4D4D4]">
                  Stock of the Day
                </span>
              )}
              {profile.sports.teams.map((team) => (
                <span
                  key={team}
                  className="rounded bg-[#F5F5F5] px-2 py-0.5 text-[11px] text-[#404040] dark:bg-[#1A1A1A] dark:text-[#D4D4D4]"
                >
                  {team}
                </span>
              ))}
              {profile.misc_topics.map((misc) => (
                <span
                  key={misc.name}
                  className="rounded bg-[#F5F5F5] px-2 py-0.5 text-[11px] text-[#404040] dark:bg-[#1A1A1A] dark:text-[#D4D4D4]"
                >
                  {misc.name}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
