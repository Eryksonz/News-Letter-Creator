"use client";

import { X } from "lucide-react";
import { MARKET_ASSETS } from "@/lib/catalog";
import type { NewsletterProfile } from "@/lib/types";

interface BlueprintSheetProps {
  open: boolean;
  profile: NewsletterProfile;
  onClose: () => void;
  onOpenPreview: () => void;
}

export function BlueprintSheet({
  open,
  profile,
  onClose,
  onOpenPreview,
}: BlueprintSheetProps) {
  if (!open) return null;

  const indexNames = profile.markets.indexes.map(
    (id) => MARKET_ASSETS.find((a) => a.id === id)?.name || id
  );
  const commodityNames = profile.markets.commodities.map(
    (id) => MARKET_ASSETS.find((a) => a.id === id)?.name || id
  );

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/50"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-[#D4D4D4] bg-white dark:border-[#333333] dark:bg-[#141414]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E5E5E5] dark:border-[#262626] px-5 py-4">
          <div>
            <p className="text-[11px] font-bold tracking-[0.12em] uppercase text-[#737373] dark:text-[#A3A3A3]">
              Configuration Blueprint
            </p>
            <h2 className="font-serif text-xl font-bold text-[#111111] dark:text-[#FAFAFA] mt-0.5">
              {profile.newsletter_title || "Your Daily Briefing"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-sm p-1.5 text-[#737373] hover:bg-[#F5F5F5] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:bg-[#1F1F1F] dark:hover:text-white"
            aria-label="Close blueprint"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5 text-sm">
          <p className="border-l-2 border-[#111111] dark:border-[#FAFAFA] pl-3 text-xs leading-relaxed text-[#525252] dark:text-[#D4D4D4]">
            Updates live as you answer. Ask the Desk Editor to adjust any weight, add a custom topic, or remove a commodity.
          </p>

          {/* Topic Weightings */}
          <section>
            <h3 className="mb-3 border-b border-[#E5E5E5] dark:border-[#262626] pb-1.5 text-[11px] font-bold tracking-[0.12em] uppercase text-[#111111] dark:text-[#FAFAFA]">
              Topic Weightings
            </h3>
            <div className="space-y-3.5">
              {profile.topics.map((t) => {
                const pct = Math.round(t.weight * 100);
                return (
                  <div key={t.name}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#111111] dark:text-[#FAFAFA]">{t.name}</span>
                      <span className="font-semibold text-[#525252] dark:text-[#D4D4D4] tabular-nums">
                        {pct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-[#E5E5E5] dark:bg-[#262626]">
                      <div
                        className="h-full bg-[#111111] dark:bg-[#FAFAFA] transition-all"
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                    {t.focus && t.focus.length > 0 && (
                      <p className="mt-1 text-[11px] leading-snug text-[#737373] dark:text-[#A3A3A3]">
                        {t.focus[0]}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Domestic vs International */}
          <section>
            <h3 className="mb-2.5 border-b border-[#E5E5E5] dark:border-[#262626] pb-1.5 text-[11px] font-bold tracking-[0.12em] uppercase text-[#111111] dark:text-[#FAFAFA]">
              Domestic vs. International
            </h3>
            <div className="flex items-center justify-between text-xs font-semibold text-[#111111] dark:text-[#FAFAFA] tabular-nums">
              <span>US: {Math.round(profile.geography.us * 100)}%</span>
              <span>Global: {Math.round(profile.geography.global * 100)}%</span>
            </div>
            <div className="mt-1.5 flex h-1.5 bg-[#E5E5E5] dark:bg-[#262626]">
              <div
                className="bg-[#111111] dark:bg-[#FAFAFA]"
                style={{ width: `${Math.round(profile.geography.us * 100)}%` }}
              />
              <div
                className="bg-[#A3A3A3] dark:bg-[#525252]"
                style={{ width: `${Math.round(profile.geography.global * 100)}%` }}
              />
            </div>
          </section>

          {/* Markets & Commodities */}
          <section>
            <h3 className="mb-2.5 border-b border-[#E5E5E5] dark:border-[#262626] pb-1.5 text-[11px] font-bold tracking-[0.12em] uppercase text-[#111111] dark:text-[#FAFAFA]">
              Tracked Markets &amp; Commodities
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {indexNames.map((n) => (
                <span
                  key={n}
                  className="rounded-sm border border-[#D4D4D4] bg-white px-2.5 py-0.5 text-xs text-[#111111] dark:border-[#404040] dark:bg-[#0A0A0A] dark:text-[#E5E5E5]"
                >
                  {n}
                </span>
              ))}
              {commodityNames.map((n) => (
                <span
                  key={n}
                  className="rounded-sm border border-[#D4D4D4] bg-[#F5F5F5] px-2.5 py-0.5 text-xs font-semibold text-[#111111] dark:border-[#404040] dark:bg-[#262626] dark:text-[#FAFAFA]"
                >
                  {n}
                </span>
              ))}
              {indexNames.length === 0 && commodityNames.length === 0 && (
                <span className="text-xs text-[#737373] dark:text-[#A3A3A3]">None selected</span>
              )}
            </div>
          </section>

          {/* Sports & Culture */}
          <section>
            <h3 className="mb-2.5 border-b border-[#E5E5E5] dark:border-[#262626] pb-1.5 text-[11px] font-bold tracking-[0.12em] uppercase text-[#111111] dark:text-[#FAFAFA]">
              Sports &amp; Culture
            </h3>
            {profile.sports.teams.length > 0 ||
            profile.sports.include_team_sales ||
            profile.misc_topics.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {profile.sports.teams.map((t) => (
                  <span
                    key={t}
                    className="rounded-sm border border-[#D4D4D4] bg-[#FAFAFA] px-2.5 py-0.5 text-xs text-[#111111] dark:border-[#404040] dark:bg-[#0A0A0A] dark:text-[#E5E5E5]"
                  >
                    {t}
                  </span>
                ))}
                {profile.sports.include_team_sales && (
                  <span className="rounded-sm border border-[#D4D4D4] bg-[#FAFAFA] px-2.5 py-0.5 text-xs text-[#111111] dark:border-[#404040] dark:bg-[#0A0A0A] dark:text-[#E5E5E5]">
                    Sports Team Sales
                  </span>
                )}
                {profile.misc_topics.map((m) => (
                  <span
                    key={m.name}
                    className="rounded-sm border border-[#D4D4D4] bg-[#F5F5F5] px-2.5 py-0.5 text-xs text-[#111111] dark:border-[#404040] dark:bg-[#262626] dark:text-[#FAFAFA]"
                  >
                    {m.name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">None added</p>
            )}
          </section>

          {/* Delivery */}
          <section className="rounded-sm border border-[#E5E5E5] bg-[#FAFAFA] p-3.5 text-xs text-[#525252] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#D4D4D4] space-y-1 tabular-nums">
            <div>
              <strong className="text-[#111111] dark:text-[#FAFAFA]">Format:</strong> ~
              {profile.format.target_read_minutes} min read ({profile.format.stories.max} stories)
            </div>
            <div>
              <strong className="text-[#111111] dark:text-[#FAFAFA]">Schedule:</strong>{" "}
              {profile.delivery.weekdays_only ? "US trading days" : "Daily"} at {profile.delivery.time_et} ET
            </div>
            <div>
              <strong className="text-[#111111] dark:text-[#FAFAFA]">Recipient:</strong>{" "}
              {profile.user.email
                ? `${profile.user.name || "Subscriber"} <${profile.user.email}>`
                : "Not provided yet"}
            </div>
          </section>
        </div>

        <div className="border-t border-[#E5E5E5] dark:border-[#262626] p-4">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenPreview();
            }}
            className="w-full rounded-sm bg-[#111111] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#262626] dark:bg-[#FAFAFA] dark:text-[#0A0A0A] dark:hover:bg-[#E5E5E5]"
          >
            Open Email Preview
          </button>
        </div>
      </aside>
    </div>
  );
}
