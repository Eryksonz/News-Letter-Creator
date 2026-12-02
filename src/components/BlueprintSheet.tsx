"use client";

import { MARKET_ASSETS } from "@/lib/catalog";
import type { NewsletterProfile } from "@/lib/types";
import { Clock, Eye, Globe2, Mail, Sparkles, TrendingUp, Trophy, X } from "lucide-react";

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

  const indexNames = profile.markets.indexes
    .map((id) => MARKET_ASSETS.find((a) => a.id === id)?.name || id);
  const commodityNames = profile.markets.commodities
    .map((id) => MARKET_ASSETS.find((a) => a.id === id)?.name || id);

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-950/50 backdrop-blur-xs"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <p className="text-[11px] font-bold tracking-widest text-blue-700 uppercase dark:text-blue-400">
              Live Briefing Blueprint
            </p>
            <h2 className="font-editorial text-lg font-semibold text-slate-900 dark:text-slate-100">
              {profile.newsletter_title || "Your Daily Briefing"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 text-sm">
          <div className="rounded-xl border border-blue-100 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-200">
            This blueprint updates automatically as you chat. Want to change a weight, add a sector, or drop a commodity? Just tell the editor in the chat.
          </div>

          {/* Topic Weights */}
          <section>
            <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold tracking-wider text-slate-500 uppercase">
              <Sparkles className="h-3.5 w-3.5 text-blue-600" />
              Topic Weightings
            </h3>
            <div className="space-y-2.5">
              {profile.topics.map((t) => {
                const pct = Math.round(t.weight * 100);
                return (
                  <div key={t.name}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {t.name}
                      </span>
                      <span className="font-mono font-semibold text-blue-700 dark:text-blue-400">
                        {pct}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-blue-700 transition-all dark:bg-blue-500"
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Geography */}
          <section className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold tracking-wider text-slate-500 uppercase">
              <Globe2 className="h-3.5 w-3.5 text-blue-600" />
              Domestic vs. International
            </h3>
            <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200">
              <span>US: {Math.round(profile.geography.us * 100)}%</span>
              <span>Global: {Math.round(profile.geography.global * 100)}%</span>
            </div>
            <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div
                className="bg-blue-900 dark:bg-blue-500"
                style={{ width: `${Math.round(profile.geography.us * 100)}%` }}
              />
              <div
                className="bg-sky-400 dark:bg-sky-300"
                style={{ width: `${Math.round(profile.geography.global * 100)}%` }}
              />
            </div>
          </section>

          {/* Markets & Commodities */}
          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold tracking-wider text-slate-500 uppercase">
              <TrendingUp className="h-3.5 w-3.5 text-blue-600" />
              Tracked Markets &amp; Commodities
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {indexNames.map((n) => (
                <span
                  key={n}
                  className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {n}
                </span>
              ))}
              {commodityNames.map((n) => (
                <span
                  key={n}
                  className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-800 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300"
                >
                  {n}
                </span>
              ))}
              {indexNames.length === 0 && commodityNames.length === 0 && (
                <span className="text-xs text-slate-400">None selected</span>
              )}
            </div>
          </section>

          {/* Sports & Misc */}
          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold tracking-wider text-slate-500 uppercase">
              <Trophy className="h-3.5 w-3.5 text-blue-600" />
              Sports &amp; Culture Corner
            </h3>
            {profile.sports.teams.length > 0 ||
            profile.sports.include_team_sales ||
            profile.misc_topics.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {profile.sports.teams.map((t) => (
                  <span
                    key={t}
                    className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                  >
                    {t}
                  </span>
                ))}
                {profile.sports.include_team_sales && (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                    Sports Team Sales
                  </span>
                )}
                {profile.misc_topics.map((m) => (
                  <span
                    key={m.name}
                    className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                  >
                    {m.name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">None added yet</p>
            )}
          </section>

          {/* Delivery & Recipient */}
          <section className="space-y-1.5 rounded-xl border border-slate-200 p-3.5 text-xs dark:border-slate-800">
            <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              <span>
                ~{profile.format.target_read_minutes} min read ({profile.format.stories.max} stories) ·{" "}
                {profile.delivery.weekdays_only ? "US trading days" : "Daily"} at{" "}
                {profile.delivery.time_et} ET
              </span>
            </div>
            <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <Mail className="h-3.5 w-3.5 text-slate-400" />
              <span>
                {profile.user.email
                  ? `${profile.user.name || "Subscriber"} <${profile.user.email}>`
                  : "Email not provided yet"}
              </span>
            </div>
          </section>
        </div>

        <div className="border-t border-slate-200 p-4 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenPreview();
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            <Eye className="h-4 w-4" />
            Preview Tailored Email
          </button>
        </div>
      </aside>
    </div>
  );
}
