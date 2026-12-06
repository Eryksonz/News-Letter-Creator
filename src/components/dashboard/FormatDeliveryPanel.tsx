"use client";

import { useState } from "react";
import {
  Check,
  CloudUpload,
  Copy,
  Download,
  Loader2,
  Mail,
  PauseCircle,
  PlayCircle,
  Plus,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { MARKET_ASSETS, MISC_CATALOG, normalizeProfile } from "@/lib/catalog";
import type { NewsletterProfile, SectionKey, SubscriberRecord } from "@/lib/types";

interface FormatDeliveryPanelProps {
  profile: NewsletterProfile;
  subscriber: SubscriberRecord | null;
  manageUrl: string | null;
  busyAction: string | null;
  onChangeProfile: (next: NewsletterProfile) => void;
  onSaveToCloud: () => void;
  onLookupEmail: (email: string) => void;
  onUpdateStatus?: (status: "active" | "paused" | "unsubscribed") => void;
  onSendSample?: () => void;
  onDownloadZip: () => void;
}

const SECTION_META: { key: SectionKey; label: string; desc: string }[] = [
  { key: "market_snapshot", label: "Market Snapshot", desc: "Indexes & commodities header table" },
  { key: "price_changes", label: "Price Changes", desc: "30-day sparklines & overnight movers" },
  { key: "economic_events", label: "Economic Events", desc: "Fed, CPI, jobs & macro prints" },
  { key: "stories", label: "Top Stories", desc: "Weighted core stories + analysis" },
  { key: "stock_of_the_day", label: "Stock of the Day", desc: "Top single-stock catalyst & 5-day chart" },
  { key: "sports", label: "Sports Desk", desc: "Followed teams, signings & recaps" },
  { key: "misc", label: "Culture & Interests", desc: "Music, film, gaming & science" },
];

const READ_PRESETS = [
  { label: "3 min", minutes: 3, maxStories: 3 },
  { label: "5 min", minutes: 5, maxStories: 5 },
  { label: "8 min", minutes: 8, maxStories: 7 },
];

const DELIVERY_TIMES = [
  { value: "06:30", label: "6:30 AM ET" },
  { value: "07:30", label: "7:30 AM ET" },
  { value: "08:30", label: "8:30 AM ET" },
  { value: "09:30", label: "9:30 AM ET" },
  { value: "10:30", label: "10:30 AM ET" },
];

const QUICK_TEAMS = [
  "Kansas City Chiefs",
  "Los Angeles Lakers",
  "New York Yankees",
  "Miami Heat",
  "Houston Texans",
];

export function FormatDeliveryPanel({
  profile,
  subscriber,
  manageUrl,
  busyAction,
  onChangeProfile,
  onSaveToCloud,
  onLookupEmail,
  onUpdateStatus,
  onSendSample,
  onDownloadZip,
}: FormatDeliveryPanelProps) {
  const [teamInput, setTeamInput] = useState("");
  const [lookupInput, setLookupInput] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);

  const indexAssets = MARKET_ASSETS.filter((a) => a.group === "index");
  const commodityAssets = MARKET_ASSETS.filter((a) => a.group === "commodity");

  const toggleSection = (key: SectionKey) => {
    const exists = profile.format.sections.includes(key);
    if (exists && profile.format.sections.length <= 1) return;
    onChangeProfile(
      normalizeProfile({
        ...profile,
        format: {
          ...profile.format,
          sections: exists
            ? profile.format.sections.filter((s) => s !== key)
            : [...profile.format.sections, key],
        },
      })
    );
  };

  const toggleAsset = (assetId: string, group: "index" | "commodity") => {
    const key = group === "index" ? "indexes" : "commodities";
    const list = profile.markets[key];
    const nextList = list.includes(assetId)
      ? list.filter((id) => id !== assetId)
      : [...list, assetId];
    onChangeProfile(
      normalizeProfile({
        ...profile,
        markets: { ...profile.markets, [key]: nextList },
      })
    );
  };

  const toggleMiscBeat = (name: string) => {
    const exists = profile.misc_topics.some((m) => m.name === name);
    onChangeProfile(
      normalizeProfile({
        ...profile,
        misc_topics: exists
          ? profile.misc_topics.filter((m) => m.name !== name)
          : [...profile.misc_topics, { name, focus: [] }],
      })
    );
  };

  const addSportsTeam = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    if (profile.sports.teams.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setTeamInput("");
      return;
    }
    onChangeProfile(
      normalizeProfile({
        ...profile,
        sports: { ...profile.sports, teams: [...profile.sports.teams, clean] },
      })
    );
    setTeamInput("");
  };

  const removeSportsTeam = (team: string) => {
    onChangeProfile(
      normalizeProfile({
        ...profile,
        sports: {
          ...profile.sports,
          teams: profile.sports.teams.filter((t) => t !== team),
        },
      })
    );
  };

  const copyManageLink = async () => {
    if (!manageUrl) return;
    try {
      await navigator.clipboard.writeText(manageUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore
    }
  };

  const inputClass =
    "h-10 w-full rounded-lg border border-[#D4D4D4] bg-neutral-100/75 px-3 text-sm text-[#111111] placeholder:text-[#737373] focus:border-[#111111] focus:outline-none dark:border-[#333333] dark:bg-neutral-900/75 dark:text-[#FAFAFA] dark:focus:border-white";

  return (
    <div className="space-y-6">
      {/* 1. Identity & Email Delivery */}
      <section className="rounded-2xl border border-[#E5E5E5] bg-white p-6 dark:border-[#262626] dark:bg-[#0E0E0E]">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3]">
          Newsletter Identity &amp; Cadence
        </p>
        <h2 className="mt-0.5 font-serif text-2xl font-bold text-[#111111] dark:text-[#FAFAFA]">
          Format &amp; Delivery Settings
        </h2>

        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
              Newsletter Title
            </label>
            <input
              type="text"
              value={profile.newsletter_title}
              onChange={(e) =>
                onChangeProfile({ ...profile, newsletter_title: e.target.value })
              }
              placeholder="Daily Briefing"
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
              Reader Name
            </label>
            <input
              type="text"
              value={profile.user.name}
              onChange={(e) =>
                onChangeProfile({
                  ...profile,
                  user: { ...profile.user, name: e.target.value },
                })
              }
              placeholder="Alex"
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
              Delivery Email
            </label>
            <input
              type="email"
              value={profile.user.email}
              onChange={(e) =>
                onChangeProfile({
                  ...profile,
                  user: { ...profile.user, email: e.target.value },
                })
              }
              placeholder="you@example.com"
              className={inputClass}
            />
          </div>
        </div>

        {/* Cadence + Read Length */}
        <div className="mt-5 grid gap-5 border-t border-[#EFEFEF] pt-5 dark:border-[#222222] md:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
              Delivery Schedule
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {[
                { label: "US Trading Days", weekdaysOnly: true },
                { label: "Every Day", weekdaysOnly: false },
              ].map((opt) => {
                const active = profile.delivery.weekdays_only === opt.weekdaysOnly;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() =>
                      onChangeProfile({
                        ...profile,
                        delivery: { ...profile.delivery, weekdays_only: opt.weekdaysOnly },
                      })
                    }
                    className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                        : "border-[#E5E5E5] text-[#525252] hover:border-[#A3A3A3] dark:border-[#262626] dark:text-[#A3A3A3]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}

              <select
                value={
                  DELIVERY_TIMES.some((t) => t.value === profile.delivery.time_et)
                    ? profile.delivery.time_et
                    : "10:30"
                }
                onChange={(e) =>
                  onChangeProfile({
                    ...profile,
                    delivery: { ...profile.delivery, time_et: e.target.value },
                  })
                }
                aria-label="Delivery time"
                className="h-8 rounded-full border border-[#E5E5E5] bg-transparent px-3 text-xs font-medium text-[#111111] dark:border-[#262626] dark:text-[#FAFAFA]"
              >
                {DELIVERY_TIMES.map((t) => (
                  <option
                    key={t.value}
                    value={t.value}
                    className="bg-white text-[#111111] dark:bg-[#111111] dark:text-[#FAFAFA]"
                  >
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-medium text-[#737373] dark:text-[#A3A3A3]">
                Length &amp; Story Count
              </span>
              <span className="font-mono font-semibold text-[#111111] tabular-nums dark:text-[#FAFAFA]">
                ~{profile.format.target_read_minutes} min · {profile.format.stories.max} stories
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {READ_PRESETS.map((preset) => {
                const active = profile.format.stories.max === preset.maxStories;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      onChangeProfile(
                        normalizeProfile({
                          ...profile,
                          format: {
                            ...profile.format,
                            target_read_minutes: preset.minutes,
                            stories: { ...profile.format.stories, max: preset.maxStories },
                          },
                        })
                      )
                    }
                    className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                        : "border-[#E5E5E5] text-[#525252] hover:border-[#A3A3A3] dark:border-[#262626] dark:text-[#A3A3A3]"
                    }`}
                  >
                    {preset.label} ({preset.maxStories})
                  </button>
                );
              })}
            </div>
            <input
              type="range"
              min={2}
              max={8}
              step={1}
              value={profile.format.stories.max}
              onChange={(e) => {
                const max = Number(e.target.value);
                onChangeProfile(
                  normalizeProfile({
                    ...profile,
                    format: {
                      ...profile.format,
                      target_read_minutes: Math.max(2, Math.min(10, max + 1)),
                      stories: { ...profile.format.stories, max },
                    },
                  })
                );
              }}
              aria-label="Maximum stories per edition"
              className="studio-slider mt-3 w-full"
            />
          </div>
        </div>
      </section>

      {/* 2. Included Sections */}
      <section className="rounded-2xl border border-[#E5E5E5] bg-white p-6 dark:border-[#262626] dark:bg-[#0E0E0E]">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3]">
          Layout Modules
        </p>
        <h3 className="mt-0.5 font-serif text-xl font-bold text-[#111111] dark:text-[#FAFAFA]">
          Edition Sections
        </h3>
        <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {SECTION_META.map((sec) => {
            const active = profile.format.sections.includes(sec.key);
            return (
              <button
                key={sec.key}
                type="button"
                onClick={() => toggleSection(sec.key)}
                className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition-all ${
                  active
                    ? "border-[#111111] bg-[#FAFAFA] text-[#111111] dark:border-white dark:bg-[#161616] dark:text-[#FAFAFA]"
                    : "border-[#E5E5E5] bg-white text-[#737373] hover:border-[#A3A3A3] dark:border-[#222222] dark:bg-[#0E0E0E] dark:text-[#737373]"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{sec.label}</span>
                  <span
                    className={`inline-flex h-4 w-4 items-center justify-center rounded-full border ${
                      active
                        ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                        : "border-[#D4D4D4] dark:border-[#404040]"
                    }`}
                  >
                    {active && <Check className="h-2.5 w-2.5" />}
                  </span>
                </div>
                <p className="mt-1 text-[11px] opacity-80">{sec.desc}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. Tracked Markets + Sports & Culture */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#E5E5E5] bg-white p-6 dark:border-[#262626] dark:bg-[#0E0E0E]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3]">
            Market Strip
          </p>
          <h3 className="mt-0.5 font-serif text-xl font-bold text-[#111111] dark:text-[#FAFAFA]">
            Indexes &amp; Commodities
          </h3>

          <div className="mt-4 space-y-4">
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#737373]">
                Equity &amp; Macro Benchmarks
              </p>
              <div className="flex flex-wrap gap-1.5">
                {indexAssets.map((asset) => {
                  const active = profile.markets.indexes.includes(asset.id);
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() => toggleAsset(asset.id, "index")}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                        active
                          ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                          : "border-[#E5E5E5] text-[#525252] hover:border-[#A3A3A3] dark:border-[#262626] dark:text-[#D4D4D4]"
                      }`}
                    >
                      {asset.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#737373]">
                Commodities &amp; Digital Assets
              </p>
              <div className="flex flex-wrap gap-1.5">
                {commodityAssets.map((asset) => {
                  const active = profile.markets.commodities.includes(asset.id);
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() => toggleAsset(asset.id, "commodity")}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                        active
                          ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                          : "border-[#E5E5E5] text-[#525252] hover:border-[#A3A3A3] dark:border-[#262626] dark:text-[#D4D4D4]"
                      }`}
                    >
                      {asset.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-[#E5E5E5] bg-white p-6 dark:border-[#262626] dark:bg-[#0E0E0E]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3]">
            Personal Extras
          </p>
          <h3 className="mt-0.5 font-serif text-xl font-bold text-[#111111] dark:text-[#FAFAFA]">
            Sports Teams &amp; Culture Beats
          </h3>

          <div className="mt-4 space-y-4">
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#737373]">
                Culture Beats
              </p>
              <div className="flex flex-wrap gap-1.5">
                {MISC_CATALOG.map((m) => {
                  const active = profile.misc_topics.some((t) => t.name === m.name);
                  return (
                    <button
                      key={m.name}
                      type="button"
                      onClick={() => toggleMiscBeat(m.name)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                        active
                          ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                          : "border-[#E5E5E5] text-[#525252] hover:border-[#A3A3A3] dark:border-[#262626] dark:text-[#D4D4D4]"
                      }`}
                    >
                      {m.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#737373]">
                Followed Sports Teams
              </p>
              <div className="flex flex-wrap gap-1.5">
                {profile.sports.teams.map((team) => (
                  <span
                    key={team}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#111111] bg-[#111111] px-3 py-1 text-xs font-medium text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                  >
                    <span>{team}</span>
                    <button
                      type="button"
                      onClick={() => removeSportsTeam(team)}
                      aria-label={`Remove ${team}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  addSportsTeam(teamInput);
                }}
                className="mt-2.5 flex gap-2"
              >
                <input
                  type="text"
                  value={teamInput}
                  onChange={(e) => setTeamInput(e.target.value)}
                  placeholder="Add any NFL, NBA, MLB, NHL, or soccer team..."
                  className="h-9 flex-1 rounded-lg border border-[#D4D4D4] bg-neutral-100/75 px-3 text-xs text-[#111111] placeholder:text-[#737373] focus:border-[#111111] focus:outline-none dark:border-[#333333] dark:bg-neutral-900/75 dark:text-[#FAFAFA]"
                />
                <button
                  type="submit"
                  disabled={!teamInput.trim()}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#E5E5E5] px-3 text-xs font-medium text-[#111111] hover:border-[#111111] disabled:opacity-35 dark:border-[#2E2E2E] dark:text-[#FAFAFA]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </form>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {QUICK_TEAMS.filter((t) => !profile.sports.teams.includes(t)).map((team) => (
                  <button
                    key={team}
                    type="button"
                    onClick={() => addSportsTeam(team)}
                    className="rounded-full border border-[#E5E5E5] px-2.5 py-0.5 text-[11px] text-[#737373] hover:border-[#A3A3A3] hover:text-[#111111] dark:border-[#262626] dark:text-[#A3A3A3]"
                  >
                    + {team}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* 4. Subscription Sync, Lookup & Actions */}
      <section className="rounded-2xl border border-[#E5E5E5] bg-[#FAFAFA] p-6 dark:border-[#262626] dark:bg-[#111111]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3]">
              Subscription &amp; Export
            </p>
            <h3 className="mt-0.5 font-serif text-xl font-bold text-[#111111] dark:text-[#FAFAFA]">
              {subscriber ? "Connected Subscription" : "Sync or Load Your Subscription"}
            </h3>
            <p className="mt-1 text-xs text-[#525252] dark:text-[#A3A3A3]">
              {subscriber
                ? `Synced as ${subscriber.email} (${subscriber.status}). Changes save straight to your profile.`
                : "Save your profile with your email to generate a personal dashboard link and enable sample email delivery."}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onSaveToCloud}
              disabled={busyAction !== null}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#111111] bg-[#111111] px-4 text-xs font-medium text-white transition-all hover:opacity-90 disabled:opacity-50 dark:border-white dark:bg-white dark:text-[#0A0A0A]"
            >
              {busyAction === "save" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CloudUpload className="h-3.5 w-3.5" />
              )}
              <span>{subscriber ? "Save Changes" : "Save & Get Dashboard Link"}</span>
            </button>

            {subscriber && onSendSample && (
              <button
                type="button"
                onClick={onSendSample}
                disabled={busyAction !== null}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E5E5E5] bg-white px-4 text-xs font-medium text-[#111111] hover:border-[#111111] disabled:opacity-50 dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#FAFAFA]"
              >
                {busyAction === "sample" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                <span>Send Sample Email</span>
              </button>
            )}

            <button
              type="button"
              onClick={onDownloadZip}
              disabled={busyAction !== null}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E5E5E5] bg-white px-4 text-xs font-medium text-[#404040] hover:border-[#111111] hover:text-[#111111] disabled:opacity-50 dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#D4D4D4]"
            >
              {busyAction === "zip" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>Download Repo ZIP</span>
            </button>
          </div>
        </div>

        {/* Shareable Manage URL */}
        {manageUrl && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E5E5] bg-white px-3.5 py-2.5 text-xs dark:border-[#262626] dark:bg-[#0A0A0A]">
            <div className="flex min-w-0 items-center gap-2">
              <Mail className="h-3.5 w-3.5 shrink-0 text-[#737373]" />
              <span className="truncate font-mono text-[11px] text-[#404040] dark:text-[#D4D4D4]">
                {manageUrl}
              </span>
            </div>
            <button
              type="button"
              onClick={copyManageLink}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#E5E5E5] px-2.5 py-1 text-[11px] font-medium text-[#111111] hover:border-[#111111] dark:border-[#262626] dark:text-[#FAFAFA]"
            >
              {copiedLink ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copiedLink ? "Copied" : "Copy Link"}</span>
            </button>
          </div>
        )}

        {/* Subscriber Status Controls OR Email Lookup */}
        {subscriber && onUpdateStatus ? (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#E5E5E5] pt-4 dark:border-[#222222]">
            {subscriber.status === "active" ? (
              <button
                type="button"
                onClick={() => onUpdateStatus("paused")}
                disabled={busyAction !== null}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3.5 text-xs font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300"
              >
                <PauseCircle className="h-3.5 w-3.5" />
                <span>Pause Delivery</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onUpdateStatus("active")}
                disabled={busyAction !== null}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3.5 text-xs font-medium text-emerald-900 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                <PlayCircle className="h-3.5 w-3.5" />
                <span>Resume Delivery</span>
              </button>
            )}
            {subscriber.status !== "unsubscribed" && (
              <button
                type="button"
                onClick={() => onUpdateStatus("unsubscribed")}
                disabled={busyAction !== null}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3.5 text-xs font-medium text-rose-800 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Unsubscribe</span>
              </button>
            )}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (lookupInput.trim()) onLookupEmail(lookupInput.trim());
            }}
            className="mt-4 flex flex-col gap-2 border-t border-[#E5E5E5] pt-4 dark:border-[#222222] sm:flex-row sm:items-center"
          >
            <span className="text-xs font-medium text-[#525252] dark:text-[#A3A3A3]">
              Already subscribed?
            </span>
            <div className="flex flex-1 gap-2">
              <input
                type="email"
                value={lookupInput}
                onChange={(e) => setLookupInput(e.target.value)}
                placeholder="Look up your saved newsletter by email..."
                className="h-9 flex-1 rounded-full border border-[#D4D4D4] bg-white px-3.5 text-xs text-[#111111] placeholder:text-[#737373] focus:border-[#111111] focus:outline-none dark:border-[#333333] dark:bg-[#0A0A0A] dark:text-[#FAFAFA]"
              />
              <button
                type="submit"
                disabled={!lookupInput.trim() || busyAction !== null}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E5E5E5] bg-white px-4 text-xs font-medium text-[#111111] hover:border-[#111111] disabled:opacity-40 dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#FAFAFA]"
              >
                <Search className="h-3.5 w-3.5" />
                <span>Load</span>
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
