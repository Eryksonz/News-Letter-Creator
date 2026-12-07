"use client";

import { useState } from "react";
import { Check, Copy, Loader2, Plus, Send, X } from "lucide-react";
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
}

const SECTION_OPTIONS: { key: SectionKey; label: string }[] = [
  { key: "market_snapshot", label: "Market Snapshot" },
  { key: "price_changes", label: "Price Changes" },
  { key: "economic_events", label: "Economic Events" },
  { key: "stories", label: "Top Stories" },
  { key: "stock_of_the_day", label: "Stock of the Day" },
  { key: "sports", label: "Sports" },
  { key: "misc", label: "Culture" },
];

const READ_PRESETS = [
  { label: "3 min", minutes: 3, maxStories: 3 },
  { label: "5 min", minutes: 5, maxStories: 5 },
  { label: "8 min", minutes: 8, maxStories: 7 },
];

const DELIVERY_TIMES = [
  { value: "06:30", label: "6:30 AM" },
  { value: "07:30", label: "7:30 AM" },
  { value: "08:00", label: "8:00 AM" },
  { value: "08:30", label: "8:30 AM" },
  { value: "09:30", label: "9:30 AM" },
  { value: "10:30", label: "10:30 AM" },
];

const COMMON_TIMEZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Phoenix",
  "Europe/London",
  "Europe/Paris",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Australia/Sydney",
];

const QUICK_TEAMS = [
  "Kansas City Chiefs",
  "Los Angeles Lakers",
  "New York Yankees",
  "Miami Heat",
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
}: FormatDeliveryPanelProps) {
  const [teamInput, setTeamInput] = useState("");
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

  // Borderless tonal chips — zero decorative outlines
  const chipClass = (active: boolean) =>
    `inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition-all duration-150 active:scale-[0.96] ${
      active
        ? "bg-[#111111] text-white dark:bg-white dark:text-[#0A0A0A]"
        : "bg-[#F4F4F4] text-[#404040] hover:bg-[#EAEAEA] hover:text-[#111111] dark:bg-[#171717] dark:text-[#C7C7C7] dark:hover:bg-[#222222] dark:hover:text-white"
    }`;

  // Clean borderless soft surface inputs
  const inputClass =
    "h-11 w-full rounded-lg border-0 bg-[#F4F4F4] px-3.5 text-[16px] sm:text-sm text-[#111111] caret-[#111111] placeholder:text-[#8A8A8A] transition-colors focus:bg-[#EDEDED] focus:outline-none dark:bg-[#171717] dark:text-[#FAFAFA] dark:caret-[#FAFAFA] dark:placeholder:text-[#737373] dark:focus:bg-[#1F1F1F]";

  return (
    <div className="space-y-12">
      <h1 className="font-serif text-3xl font-bold tracking-tight text-[#111111] dark:text-[#FAFAFA]">
        Settings
      </h1>

      {/* 1. Details & Schedule */}
      <section className="space-y-4">
        <div>
          <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
            Title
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

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
              Name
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
            <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
              Email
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

        <div className="space-y-3.5 pt-2">
          <div>
            <span className="mb-2 block font-mono text-[10px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
              Cadence
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {[
                { label: "Weekdays", weekdaysOnly: true },
                { label: "Every day", weekdaysOnly: false },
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
                    className={chipClass(active)}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
                Local time
              </label>
              <select
                value={
                  DELIVERY_TIMES.some(
                    (t) => t.value === (profile.delivery.time_local || profile.delivery.time_et)
                  )
                    ? profile.delivery.time_local || profile.delivery.time_et
                    : "08:00"
                }
                onChange={(e) =>
                  onChangeProfile({
                    ...profile,
                    delivery: {
                      ...profile.delivery,
                      time_et: e.target.value,
                      time_local: e.target.value,
                    },
                  })
                }
                aria-label="Local delivery time"
                className={inputClass}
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

            <div>
              <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
                Timezone
              </label>
              <select
                value={profile.user.timezone || "America/New_York"}
                onChange={(e) =>
                  onChangeProfile({
                    ...profile,
                    user: { ...profile.user, timezone: e.target.value },
                  })
                }
                aria-label="Timezone"
                className={inputClass}
              >
                {Array.from(
                  new Set([profile.user.timezone || "America/New_York", ...COMMON_TIMEZONES])
                ).map((tz) => (
                  <option
                    key={tz}
                    value={tz}
                    className="bg-white text-[#111111] dark:bg-[#111111] dark:text-[#FAFAFA]"
                  >
                    {tz.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Length & Sections */}
      <section className="space-y-7">
        <div className="space-y-3">
          <div className="flex items-center justify-between font-mono text-[11px] text-[#8A8A8A] dark:text-[#737373]">
            <span className="uppercase tracking-wider">Length</span>
            <span className="tabular-nums">{profile.format.stories.max} stories</span>
          </div>
          <div className="flex flex-wrap gap-2">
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
                  className={chipClass(active)}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-3">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
            Sections
          </span>
          <div className="flex flex-wrap gap-2">
            {SECTION_OPTIONS.map((sec) => {
              const active = profile.format.sections.includes(sec.key);
              return (
                <button
                  key={sec.key}
                  type="button"
                  onClick={() => toggleSection(sec.key)}
                  aria-pressed={active}
                  className={chipClass(active)}
                >
                  <span>{sec.label}</span>
                  {active && <Check className="animate-check-pop h-3.5 w-3.5" />}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Markets */}
      <section className="space-y-7">
        <div className="space-y-3">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
            Indexes &amp; rates
          </span>
          <div className="flex flex-wrap gap-2">
            {indexAssets.map((asset) => {
              const active = profile.markets.indexes.includes(asset.id);
              return (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => toggleAsset(asset.id, "index")}
                  aria-pressed={active}
                  className={chipClass(active)}
                >
                  <span>{asset.name}</span>
                  {active && <Check className="animate-check-pop h-3.5 w-3.5" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-3">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
            Commodities &amp; crypto
          </span>
          <div className="flex flex-wrap gap-2">
            {commodityAssets.map((asset) => {
              const active = profile.markets.commodities.includes(asset.id);
              return (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => toggleAsset(asset.id, "commodity")}
                  aria-pressed={active}
                  className={chipClass(active)}
                >
                  <span>{asset.name}</span>
                  {active && <Check className="animate-check-pop h-3.5 w-3.5" />}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. Sports & Culture */}
      <section className="space-y-7">
        <div className="space-y-3">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
            Culture
          </span>
          <div className="flex flex-wrap gap-2">
            {MISC_CATALOG.map((m) => {
              const active = profile.misc_topics.some((t) => t.name === m.name);
              return (
                <button
                  key={m.name}
                  type="button"
                  onClick={() => toggleMiscBeat(m.name)}
                  aria-pressed={active}
                  className={chipClass(active)}
                >
                  <span>{m.name}</span>
                  {active && <Check className="animate-check-pop h-3.5 w-3.5" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-3">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
            Sports teams
          </span>
          {profile.sports.teams.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {profile.sports.teams.map((team) => (
                <span
                  key={team}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-3.5 py-1.5 text-xs font-medium text-white dark:bg-white dark:text-[#0A0A0A]"
                >
                  <span>{team}</span>
                  <button
                    type="button"
                    onClick={() => removeSportsTeam(team)}
                    aria-label={`Remove ${team}`}
                    className="opacity-70 hover:opacity-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              addSportsTeam(teamInput);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={teamInput}
              onChange={(e) => setTeamInput(e.target.value)}
              placeholder="Add any sports team..."
              className="h-10 flex-1 rounded-full border-0 bg-[#F4F4F4] px-4 text-sm text-[#111111] placeholder:text-[#8A8A8A] focus:bg-[#EDEDED] focus:outline-none dark:bg-[#171717] dark:text-[#FAFAFA] dark:placeholder:text-[#737373] dark:focus:bg-[#1F1F1F]"
            />
            <button
              type="submit"
              disabled={!teamInput.trim()}
              aria-label="Add team"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F4F4F4] text-[#525252] transition-colors hover:bg-[#E5E5E5] hover:text-[#111111] disabled:opacity-30 dark:bg-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#242424] dark:hover:text-white"
            >
              <Plus className="h-4 w-4" />
            </button>
          </form>

          <div className="flex flex-wrap gap-3 pt-0.5 text-xs text-[#8A8A8A] dark:text-[#737373]">
            {QUICK_TEAMS.filter((t) => !profile.sports.teams.includes(t)).map((team) => (
              <button
                key={team}
                type="button"
                onClick={() => addSportsTeam(team)}
                className="transition-colors hover:text-[#111111] dark:hover:text-white"
              >
                + {team}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 5. Account & Delivery */}
      <section className="space-y-5 border-t border-[#F0F0F0] pt-8 dark:border-[#1A1A1A]">
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={onSaveToCloud}
            disabled={busyAction !== null}
            className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-full bg-[#111111] px-5 text-sm font-medium text-white transition-opacity hover:opacity-85 active:scale-[0.98] disabled:opacity-40 dark:bg-white dark:text-[#0A0A0A]"
          >
            {busyAction === "save" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{subscriber ? "Save changes" : "Sign in to save"}</span>
          </button>

          {subscriber && onSendSample && (
            <button
              type="button"
              onClick={onSendSample}
              disabled={busyAction !== null}
              className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#525252] transition-colors hover:text-[#111111] disabled:opacity-40 dark:text-[#A3A3A3] dark:hover:text-white"
            >
              {busyAction === "sample" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>Send sample</span>
            </button>
          )}
        </div>

        {manageUrl && (
          <div className="flex items-center justify-between gap-3 text-xs text-[#737373] dark:text-[#8E8E8E]">
            <span className="truncate font-mono text-[11px]">{manageUrl}</span>
            <button
              type="button"
              onClick={copyManageLink}
              className="inline-flex shrink-0 items-center gap-1 font-medium text-[#111111] hover:opacity-70 dark:text-[#FAFAFA]"
            >
              {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedLink ? "Copied" : "Copy link"}</span>
            </button>
          </div>
        )}

        {subscriber && onUpdateStatus ? (
          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-[#737373] dark:text-[#8E8E8E]">
            <span>
              Status:{" "}
              <strong className="font-medium text-[#111111] dark:text-[#FAFAFA]">
                {subscriber.status}
              </strong>
            </span>
            {subscriber.status === "active" ? (
              <button
                type="button"
                onClick={() => onUpdateStatus("paused")}
                disabled={busyAction !== null}
                className="transition-colors hover:text-[#111111] dark:hover:text-white"
              >
                Pause delivery
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onUpdateStatus("active")}
                disabled={busyAction !== null}
                className="transition-colors hover:text-[#111111] dark:hover:text-white"
              >
                Resume delivery
              </button>
            )}
            {subscriber.status !== "unsubscribed" && (
              <button
                type="button"
                onClick={() => onUpdateStatus("unsubscribed")}
                disabled={busyAction !== null}
                className="transition-colors hover:text-rose-600 dark:hover:text-rose-400"
              >
                Unsubscribe
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3 rounded-xl border border-[#EAEAEA] bg-[#FAFAFA] p-4 sm:flex-row sm:items-center sm:justify-between dark:border-[#242424] dark:bg-[#141414]">
            <div className="space-y-0.5">
              <p className="text-xs font-medium text-[#111111] dark:text-[#FAFAFA]">
                Sync across devices
              </p>
              <p className="text-xs text-[#737373] dark:text-[#8E8E8E]">
                Sign in with a 6-digit email code or magic link to save and manage daily delivery.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onLookupEmail(profile.user.email || "")}
              className="inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-[#111111] px-4 text-xs font-medium text-white transition-opacity hover:opacity-85 dark:bg-white dark:text-[#0A0A0A]"
            >
              Sign in
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
