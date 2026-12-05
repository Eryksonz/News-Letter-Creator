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
      className="fixed inset-0 z-40 flex justify-end bg-[#0F172A]/50"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-[#CBD5E1] bg-white dark:border-[#334155] dark:bg-[#111827]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-[#1F2937] px-5 py-4">
          <div>
            <p className="text-[11px] font-bold tracking-[0.12em] uppercase text-[#1D4ED8] dark:text-[#60A5FA]">
              Configuration Blueprint
            </p>
            <h2 className="font-serif text-xl font-bold text-[#0F172A] dark:text-white mt-0.5">
              {profile.newsletter_title || "Your Daily Briefing"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-sm p-1.5 text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-white"
            aria-label="Close blueprint"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5 text-sm">
          <p className="border-l-2 border-[#2563EB] dark:border-[#60A5FA] pl-3 text-xs leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
            Updates live as you answer. Ask the Desk Editor to adjust any weight, add a custom topic, or remove a commodity.
          </p>

          {/* Topic Weightings */}
          <section>
            <h3 className="mb-3 border-b border-[#E2E8F0] dark:border-[#1F2937] pb-1.5 text-[11px] font-bold tracking-[0.12em] uppercase text-[#1E3A8A] dark:text-[#93C5FD]">
              Topic Weightings
            </h3>
            <div className="space-y-3.5">
              {profile.topics.map((t) => {
                const pct = Math.round(t.weight * 100);
                return (
                  <div key={t.name}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#0F172A] dark:text-[#F8FAFC]">{t.name}</span>
                      <span className="font-semibold text-[#1D4ED8] dark:text-[#60A5FA] tabular-nums">
                        {pct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-[#E2E8F0] dark:bg-[#1F2937]">
                      <div
                        className="h-full bg-[#1E3A8A] dark:bg-[#3B82F6] transition-all"
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                    {t.focus && t.focus.length > 0 && (
                      <p className="mt-1 text-[11px] leading-snug text-[#64748B] dark:text-[#94A3B8]">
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
            <h3 className="mb-2.5 border-b border-[#E2E8F0] dark:border-[#1F2937] pb-1.5 text-[11px] font-bold tracking-[0.12em] uppercase text-[#1E3A8A] dark:text-[#93C5FD]">
              Domestic vs. International
            </h3>
            <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
              <span>US: {Math.round(profile.geography.us * 100)}%</span>
              <span>Global: {Math.round(profile.geography.global * 100)}%</span>
            </div>
            <div className="mt-1.5 flex h-1.5 bg-[#E2E8F0] dark:bg-[#1F2937]">
              <div
                className="bg-[#1E3A8A] dark:bg-[#3B82F6]"
                style={{ width: `${Math.round(profile.geography.us * 100)}%` }}
              />
              <div
                className="bg-[#60A5FA] dark:bg-[#93C5FD]"
                style={{ width: `${Math.round(profile.geography.global * 100)}%` }}
              />
            </div>
          </section>

          {/* Markets & Commodities */}
          <section>
            <h3 className="mb-2.5 border-b border-[#E2E8F0] dark:border-[#1F2937] pb-1.5 text-[11px] font-bold tracking-[0.12em] uppercase text-[#1E3A8A] dark:text-[#93C5FD]">
              Tracked Markets &amp; Commodities
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {indexNames.map((n) => (
                <span
                  key={n}
                  className="rounded-sm border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-xs text-[#0F172A] dark:border-[#334155] dark:bg-[#0B1120] dark:text-[#E2E8F0]"
                >
                  {n}
                </span>
              ))}
              {commodityNames.map((n) => (
                <span
                  key={n}
                  className="rounded-sm border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-0.5 text-xs font-semibold text-[#1E3A8A] dark:border-[#1E3A8A] dark:bg-[#172554] dark:text-[#BFDBFE]"
                >
                  {n}
                </span>
              ))}
              {indexNames.length === 0 && commodityNames.length === 0 && (
                <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">None selected</span>
              )}
            </div>
          </section>

          {/* Sports & Culture */}
          <section>
            <h3 className="mb-2.5 border-b border-[#E2E8F0] dark:border-[#1F2937] pb-1.5 text-[11px] font-bold tracking-[0.12em] uppercase text-[#1E3A8A] dark:text-[#93C5FD]">
              Sports &amp; Culture
            </h3>
            {profile.sports.teams.length > 0 ||
            profile.sports.include_team_sales ||
            profile.misc_topics.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {profile.sports.teams.map((t) => (
                  <span
                    key={t}
                    className="rounded-sm border border-[#CBD5E1] bg-[#F8FAFC] px-2.5 py-0.5 text-xs text-[#0F172A] dark:border-[#334155] dark:bg-[#0B1120] dark:text-[#E2E8F0]"
                  >
                    {t}
                  </span>
                ))}
                {profile.sports.include_team_sales && (
                  <span className="rounded-sm border border-[#CBD5E1] bg-[#F8FAFC] px-2.5 py-0.5 text-xs text-[#0F172A] dark:border-[#334155] dark:bg-[#0B1120] dark:text-[#E2E8F0]">
                    Sports Team Sales
                  </span>
                )}
                {profile.misc_topics.map((m) => (
                  <span
                    key={m.name}
                    className="rounded-sm border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-0.5 text-xs text-[#1E3A8A] dark:border-[#1E3A8A] dark:bg-[#172554] dark:text-[#BFDBFE]"
                  >
                    {m.name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">None added</p>
            )}
          </section>

          {/* Delivery */}
          <section className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs text-[#475569] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#CBD5E1] space-y-1 tabular-nums">
            <div>
              <strong className="text-[#0F172A] dark:text-[#F8FAFC]">Format:</strong> ~
              {profile.format.target_read_minutes} min read ({profile.format.stories.max} stories)
            </div>
            <div>
              <strong className="text-[#0F172A] dark:text-[#F8FAFC]">Schedule:</strong>{" "}
              {profile.delivery.weekdays_only ? "US trading days" : "Daily"} at {profile.delivery.time_et} ET
            </div>
            <div>
              <strong className="text-[#0F172A] dark:text-[#F8FAFC]">Recipient:</strong>{" "}
              {profile.user.email
                ? `${profile.user.name || "Subscriber"} <${profile.user.email}>`
                : "Not provided yet"}
            </div>
          </section>
        </div>

        <div className="border-t border-[#E2E8F0] dark:border-[#1F2937] p-4">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenPreview();
            }}
            className="w-full rounded-sm bg-[#1E3A8A] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] dark:bg-[#2563EB] dark:hover:bg-[#3B82F6]"
          >
            Open Email Preview
          </button>
        </div>
      </aside>
    </div>
  );
}
