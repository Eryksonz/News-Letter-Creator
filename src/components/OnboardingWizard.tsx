"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import {
  MARKET_ASSETS,
  MISC_CATALOG,
  TOPIC_CATALOG,
  createDefaultProfile,
  normalizeProfile,
} from "@/lib/catalog";
import type { NewsletterProfile, SectionKey } from "@/lib/types";
import { CustomTopicDesk } from "./CustomTopicDesk";
import { DeployRepoCard } from "./DeployRepoCard";
import { EmailPreviewModal } from "./EmailPreviewModal";
import { LiveEditionPreview } from "./LiveEditionPreview";
import { SiteFooter } from "./SiteFooter";
import { ThemeToggle } from "./ThemeToggle";

const DRAFT_STORAGE_KEY = "briefing_studio_onboarding_v2";

const STEPS = [
  { id: 1, short: "Topics", title: "Choose your coverage beats" },
  { id: 2, short: "Balance", title: "Set focus & regional balance" },
  { id: 3, short: "Markets", title: "Pick tracked markets & sections" },
  { id: 4, short: "Extras", title: "Sports, culture & noise filters" },
  { id: 5, short: "Custom", title: "Add any unlisted topic" },
  { id: 6, short: "Launch", title: "Schedule & launch your briefing" },
] as const;

const STARTER_PRESETS: { label: string; topics: string[]; indexes: string[]; commodities: string[] }[] = [
  {
    label: "Markets & Tech",
    topics: ["Markets", "Tech/AI"],
    indexes: ["sp500", "dow", "nasdaq"],
    commodities: ["wti", "gold"],
  },
  {
    label: "Energy & Geopolitics",
    topics: ["Markets", "Energy", "Geopolitics"],
    indexes: ["sp500", "ftse100", "us10y"],
    commodities: ["wti", "brent", "natgas", "gold"],
  },
  {
    label: "Finance & Healthcare",
    topics: ["Markets", "Financial Services/Fintech", "Healthcare"],
    indexes: ["sp500", "dow", "nasdaq", "us10y"],
    commodities: ["gold"],
  },
  {
    label: "Macro & Crypto",
    topics: ["Markets", "Tech/AI", "Crypto"],
    indexes: ["sp500", "nasdaq", "us10y", "dxy"],
    commodities: ["gold", "btc", "eth"],
  },
];

const GEO_PRESETS = [
  { label: "90% US · 10% Global", us: 0.9 },
  { label: "70% US · 30% Global", us: 0.7 },
  { label: "50% US · 50% Global", us: 0.5 },
  { label: "30% US · 70% Global", us: 0.3 },
];

const READ_LENGTH_OPTIONS = [
  { label: "Quick", minutes: 3, maxStories: 3, desc: "3 core stories" },
  { label: "Standard", minutes: 5, maxStories: 5, desc: "5 core stories" },
  { label: "Deep", minutes: 8, maxStories: 7, desc: "7 core stories" },
];

const POPULAR_TEAMS = [
  "Kansas City Chiefs",
  "Los Angeles Lakers",
  "New York Yankees",
  "Dallas Cowboys",
  "Boston Celtics",
  "New York Rangers",
];

const DELIVERY_TIMES = [
  { value: "06:30", label: "6:30 AM ET" },
  { value: "07:30", label: "7:30 AM ET" },
  { value: "08:30", label: "8:30 AM ET" },
  { value: "10:30", label: "10:30 AM ET" },
];

const TIMEZONES = [
  { value: "America/New_York", label: "Eastern (ET)" },
  { value: "America/Chicago", label: "Central (CT)" },
  { value: "America/Denver", label: "Mountain (MT)" },
  { value: "America/Los_Angeles", label: "Pacific (PT)" },
  { value: "Europe/London", label: "London (GMT/BST)" },
];

export function OnboardingWizard() {
  const searchParams = useSearchParams();
  const githubConnected = searchParams.get("githubConnected");
  const githubError = searchParams.get("githubError");

  const [step, setStep] = useState<number>(1);
  const [maxVisitedStep, setMaxVisitedStep] = useState<number>(1);
  const [profile, setProfile] = useState<NewsletterProfile>(() => createDefaultProfile());
  const [hydrated, setHydrated] = useState(false);

  const [teamInput, setTeamInput] = useState("");
  const [ignoreInput, setIgnoreInput] = useState("");

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);

  // Restore saved draft (and jump straight to Launch step if returning from GitHub OAuth)
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          step?: number;
          maxVisitedStep?: number;
          profile?: NewsletterProfile;
        };
        if (parsed.profile) {
          setProfile(normalizeProfile(parsed.profile));
        }
        if (typeof parsed.maxVisitedStep === "number") {
          setMaxVisitedStep(Math.min(6, Math.max(1, parsed.maxVisitedStep)));
        }
        if (typeof parsed.step === "number") {
          setStep(Math.min(6, Math.max(1, parsed.step)));
        }
      }
    } catch {
      // ignore storage issues
    }
    if (githubConnected || githubError) {
      setStep(6);
      setMaxVisitedStep(6);
    }
    setHydrated(true);
  }, [githubConnected, githubError]);

  const persistDraft = useCallback(
    (overrideStep?: number) => {
      try {
        sessionStorage.setItem(
          DRAFT_STORAGE_KEY,
          JSON.stringify({
            step: overrideStep ?? step,
            maxVisitedStep: Math.max(maxVisitedStep, overrideStep ?? step),
            profile,
          })
        );
      } catch {
        // ignore
      }
    },
    [step, maxVisitedStep, profile]
  );

  useEffect(() => {
    if (!hydrated) return;
    persistDraft();
  }, [hydrated, persistDraft]);

  const goToStep = (next: number) => {
    const clamped = Math.min(6, Math.max(1, next));
    setStep(clamped);
    setMaxVisitedStep((prev) => Math.max(prev, clamped));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleReset = () => {
    setProfile(createDefaultProfile());
    setStep(1);
    setMaxVisitedStep(1);
    setTeamInput("");
    setIgnoreInput("");
    try {
      sessionStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // ignore
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openPreview = useCallback(async () => {
    setPreviewOpen(true);
    setPreviewLoading(true);
    try {
      const res = await fetch("/api/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile }),
      });
      const data = await res.json();
      setPreviewHtml(data.html || "");
    } catch {
      setPreviewHtml("<p style='padding:24px;font-family:sans-serif'>Unable to load preview.</p>");
    } finally {
      setPreviewLoading(false);
    }
  }, [profile]);

  // --- Profile Mutators ---

  const applyPreset = (preset: (typeof STARTER_PRESETS)[number]) => {
    const equalWeight = Number((1 / preset.topics.length).toFixed(3));
    const nextTopics = preset.topics.map((name) => {
      const cat = TOPIC_CATALOG.find((c) => c.name === name);
      return {
        name,
        weight: equalWeight,
        focus: cat?.defaultFocus || [],
      };
    });
    setProfile((prev) =>
      normalizeProfile({
        ...prev,
        topics: nextTopics,
        markets: {
          indexes: preset.indexes,
          commodities: preset.commodities,
        },
      })
    );
  };

  const toggleTopic = (topicName: string) => {
    setProfile((prev) => {
      const exists = prev.topics.some((t) => t.name === topicName);
      if (exists) {
        if (prev.topics.length <= 1) return prev; // Keep at least 1 topic selected
        const remaining = prev.topics.filter((t) => t.name !== topicName);
        return normalizeProfile({ ...prev, topics: remaining });
      }
      const cat = TOPIC_CATALOG.find((c) => c.name === topicName);
      const addedWeight = 1 / (prev.topics.length + 1);
      const scaled = prev.topics.map((t) => ({
        ...t,
        weight: t.weight * (1 - addedWeight),
      }));
      return normalizeProfile({
        ...prev,
        topics: [
          ...scaled,
          {
            name: topicName,
            weight: addedWeight,
            focus: cat?.defaultFocus || [],
          },
        ],
      });
    });
  };

  const updateTopicWeight = (topicName: string, targetPct: number) => {
    setProfile((prev) => {
      if (prev.topics.length <= 1) return prev;
      const clamped = Math.min(85, Math.max(10, targetPct)) / 100;
      const others = prev.topics.filter((t) => t.name !== topicName);
      const othersSum = others.reduce((acc, t) => acc + t.weight, 0) || 1;
      const remainder = Math.max(0.05, 1 - clamped);
      const nextTopics = prev.topics.map((t) =>
        t.name === topicName
          ? { ...t, weight: clamped }
          : { ...t, weight: (t.weight / othersSum) * remainder }
      );
      return normalizeProfile({ ...prev, topics: nextTopics });
    });
  };

  const resetEqualWeights = () => {
    setProfile((prev) => {
      const equal = 1 / prev.topics.length;
      return normalizeProfile({
        ...prev,
        topics: prev.topics.map((t) => ({ ...t, weight: equal })),
      });
    });
  };

  const setUsShare = (usDecimal: number) => {
    const us = Math.min(1, Math.max(0, Number(usDecimal.toFixed(2))));
    const global = Number((1 - us).toFixed(2));
    setProfile((prev) => normalizeProfile({ ...prev, geography: { us, global } }));
  };

  const setReadLength = (minutes: number, maxStories: number) => {
    setProfile((prev) =>
      normalizeProfile({
        ...prev,
        format: {
          ...prev.format,
          target_read_minutes: minutes,
          stories: { ...prev.format.stories, max: maxStories },
        },
      })
    );
  };

  const toggleAsset = (assetId: string, group: "index" | "commodity") => {
    setProfile((prev) => {
      const key = group === "index" ? "indexes" : "commodities";
      const list = prev.markets[key];
      const nextList = list.includes(assetId)
        ? list.filter((id) => id !== assetId)
        : [...list, assetId];
      const nextMarkets = { ...prev.markets, [key]: nextList };
      const hasAnyAssets = nextMarkets.indexes.length + nextMarkets.commodities.length > 0;
      let nextSections = [...prev.format.sections];
      if (hasAnyAssets && !nextSections.includes("market_snapshot")) {
        nextSections = ["market_snapshot", "price_changes", ...nextSections];
      }
      return normalizeProfile({
        ...prev,
        markets: nextMarkets,
        format: { ...prev.format, sections: nextSections },
      });
    });
  };

  const toggleSection = (sectionKey: SectionKey) => {
    setProfile((prev) => {
      const exists = prev.format.sections.includes(sectionKey);
      const nextSections = exists
        ? prev.format.sections.filter((s) => s !== sectionKey)
        : [...prev.format.sections, sectionKey];
      return normalizeProfile({
        ...prev,
        format: { ...prev.format, sections: nextSections },
      });
    });
  };

  const toggleMiscBeat = (name: string) => {
    setProfile((prev) => {
      const exists = prev.misc_topics.some((m) => m.name === name);
      const nextMisc = exists
        ? prev.misc_topics.filter((m) => m.name !== name)
        : [...prev.misc_topics, { name, focus: [] }];
      return normalizeProfile({ ...prev, misc_topics: nextMisc });
    });
  };

  const addSportsTeam = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    setProfile((prev) => {
      if (prev.sports.teams.some((t) => t.toLowerCase() === clean.toLowerCase())) {
        return prev;
      }
      return normalizeProfile({
        ...prev,
        sports: { ...prev.sports, teams: [...prev.sports.teams, clean] },
      });
    });
    setTeamInput("");
  };

  const removeSportsTeam = (team: string) => {
    setProfile((prev) =>
      normalizeProfile({
        ...prev,
        sports: {
          ...prev.sports,
          teams: prev.sports.teams.filter((t) => t !== team),
        },
      })
    );
  };

  const addIgnoreRule = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    setProfile((prev) => {
      if (prev.ignore.some((i) => i.toLowerCase() === clean.toLowerCase())) return prev;
      return normalizeProfile({ ...prev, ignore: [...prev.ignore, clean] });
    });
    setIgnoreInput("");
  };

  const removeIgnoreRule = (rule: string) => {
    setProfile((prev) =>
      normalizeProfile({
        ...prev,
        ignore: prev.ignore.filter((i) => i !== rule),
      })
    );
  };

  const currentStepMeta = STEPS[step - 1];
  const progressPct = (step / STEPS.length) * 100;
  const indexAssets = MARKET_ASSETS.filter((a) => a.group === "index");
  const commodityAssets = MARKET_ASSETS.filter((a) => a.group === "commodity");

  const inputClass =
    "h-10 w-full rounded-md border border-[#D4D4D4] bg-neutral-100/75 px-3 text-[16px] sm:text-sm text-[#111111] caret-[#111111] placeholder:text-[#737373] focus:border-[#111111] focus:bg-neutral-100 focus:outline-none dark:border-[#333333] dark:bg-neutral-900/75 dark:text-[#FAFAFA] dark:caret-[#FAFAFA] dark:placeholder:text-[#737373] dark:focus:border-[#FAFAFA] dark:focus:bg-neutral-900";

  return (
    <div className="flex min-h-[100dvh] flex-col overflow-x-hidden bg-white text-[#111111] dark:bg-[#0A0A0A] dark:text-[#FAFAFA] transition-colors">
      {/* Minimal Focused Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#E5E5E5] bg-white/95 backdrop-blur-sm dark:border-[#262626] dark:bg-[#0A0A0A]/95">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          {/* Brand Wordmark (logo remains strictly in favicon) */}
          <button
            type="button"
            onClick={() => goToStep(1)}
            className="text-left text-[15px] font-semibold tracking-tight text-[#111111] dark:text-[#FAFAFA]"
          >
            Briefing Studio
          </button>

          {/* Desktop Quiet Stepper */}
          <nav
            aria-label="Onboarding progress"
            className="hidden items-center gap-1.5 lg:flex"
          >
            {STEPS.map((s) => {
              const isActive = s.id === step;
              const isDone = s.id < step;
              const canClick = s.id <= maxVisitedStep || isDone;
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={!canClick}
                  onClick={() => canClick && goToStep(s.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium transition-colors ${
                    isActive
                      ? "text-[#111111] dark:text-[#FAFAFA]"
                      : isDone
                      ? "text-[#525252] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
                      : canClick
                      ? "text-[#737373] hover:text-[#111111] dark:text-[#737373] dark:hover:text-[#D4D4D4]"
                      : "cursor-default text-[#A3A3A3] dark:text-[#525252]"
                  }`}
                >
                  <span
                    className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums transition-colors ${
                      isActive
                        ? "bg-[#2563EB] text-white shadow-[0_1px_2px_rgba(37,99,235,0.3)] dark:bg-[#3B82F6] dark:text-white"
                        : isDone
                        ? "border border-[#2563EB]/35 text-[#2563EB] dark:border-[#3B82F6]/45 dark:text-[#60A5FA]"
                        : "border border-[#D4D4D4] text-[#737373] dark:border-[#333333] dark:text-[#737373]"
                    }`}
                  >
                    {isDone ? <Check className="h-3 w-3" /> : s.id}
                  </span>
                  <span
                    className={
                      isActive
                        ? "font-semibold text-[#111111] dark:text-[#FAFAFA]"
                        : undefined
                    }
                  >
                    {s.short}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Right Controls: Preview + Theme Toggle */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openPreview}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#E5E5E5] bg-white px-2.5 text-xs font-medium text-[#111111] transition-colors hover:border-[#A3A3A3] hover:bg-[#FAFAFA] dark:border-[#262626] dark:bg-[#141414] dark:text-[#FAFAFA] dark:hover:border-[#525252] dark:hover:bg-[#1C1C1C]"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Preview</span>
            </button>
            <ThemeToggle />
          </div>
        </div>

        {/* Mobile / Tablet Compact Progress Strip */}
        <div className="border-t border-[#F0F0F0] bg-white px-4 py-2 dark:border-[#1F1F1F] dark:bg-[#0A0A0A] lg:hidden">
          <div className="mx-auto max-w-2xl">
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-medium text-[#111111] dark:text-[#FAFAFA]">
                {currentStepMeta.short}
              </span>
              <span className="text-[#737373] dark:text-[#A3A3A3] tabular-nums">
                Step <span className="font-semibold text-[#2563EB] dark:text-[#60A5FA]">{step}</span> of {STEPS.length}
              </span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-[#EFEFEF] dark:bg-[#222222]">
              <div
                className="h-full rounded-full bg-[#2563EB] transition-all duration-300 dark:bg-[#3B82F6]"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>
      </header>

      {/* Main Split-Workspace Canvas */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-10">
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-10">
          {/* Left Focused Onboarding Column */}
          <div className="mx-auto w-full max-w-2xl lg:col-span-7 lg:max-w-none">
            {/* Step Heading */}
            <div className="mb-6 sm:mb-7">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3] tabular-nums">
                Step {step} of {STEPS.length}
              </p>
              <h1 className="mt-1.5 font-serif text-2xl font-bold tracking-tight text-[#111111] dark:text-[#FAFAFA] sm:text-3xl">
                {currentStepMeta.title}
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-[#525252] dark:text-[#A3A3A3]">
                {step === 1 &&
                  "Select the sectors you want in your morning briefing. Every story is fact-checked and delivered automatically from your own private GitHub repo."}
                {step === 2 &&
                  "Dial in how much space each beat gets, your US vs. international mix, and your ideal morning read length."}
                {step === 3 &&
                  "Choose the equity indexes, commodities, and recurring market modules shown at the top of each edition."}
                {step === 4 &&
                  "Optionally include game recaps for your favorite teams, culture beats, or topics you never want to see."}
                {step === 5 &&
                  "Want coverage outside our standard catalog? Tell our editorial desk what to follow—we'll ask a couple of quick quality questions so the signal stays high."}
                {step === 6 &&
                  "Confirm your delivery schedule, connect GitHub, and deploy your private daily newsletter on free tiers."}
              </p>
            </div>

            {/* ================= STEP 1: TOPICS ================= */}
            {step === 1 && (
              <div className="space-y-5">
                {/* Quick Starter Templates (Notion pattern) */}
                <div>
                  <p className="mb-2 text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
                    Quick templates
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {STARTER_PRESETS.map((preset) => {
                      const active =
                        profile.topics.length === preset.topics.length &&
                        preset.topics.every((n) =>
                          profile.topics.some((t) => t.name === n)
                        );
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => applyPreset(preset)}
                          className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? "border-[#111111] bg-[#111111] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#0A0A0A]"
                              : "border-[#E5E5E5] bg-white text-[#404040] hover:border-[#A3A3A3] hover:text-[#111111] dark:border-[#262626] dark:bg-[#141414] dark:text-[#D4D4D4] dark:hover:border-[#525252] dark:hover:text-white"
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Curated Topic Card Grid */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {TOPIC_CATALOG.map((topic) => {
                    const selected = profile.topics.some((t) => t.name === topic.name);
                    return (
                      <button
                        key={topic.name}
                        type="button"
                        onClick={() => toggleTopic(topic.name)}
                        aria-pressed={selected}
                        className={`group flex items-start justify-between gap-3 rounded-lg border p-3.5 text-left transition-all ${
                          selected
                            ? "border-[#111111] bg-white ring-1 ring-[#111111] dark:border-[#FAFAFA] dark:bg-[#111111] dark:ring-[#FAFAFA]"
                            : "border-[#E5E5E5] bg-white hover:border-[#A3A3A3] dark:border-[#262626] dark:bg-[#0A0A0A] dark:hover:border-[#525252]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
                            {topic.name}
                          </div>
                          <p className="mt-1 text-xs leading-snug text-[#737373] dark:text-[#A3A3A3]">
                            {topic.tagline}
                          </p>
                        </div>
                        <span
                          className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                            selected
                              ? "border-[#111111] bg-[#111111] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#0A0A0A]"
                              : "border-[#D4D4D4] bg-white text-transparent group-hover:border-[#A3A3A3] dark:border-[#333333] dark:bg-[#0A0A0A]"
                          }`}
                        >
                          <Check className="h-3 w-3" />
                        </span>
                      </button>
                    );
                  })}
                </div>

                <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
                  Don&apos;t see a niche beat you want? You can add custom unlisted topics in Step 5.
                </p>
              </div>
            )}

            {/* ================= STEP 2: BALANCE ================= */}
            {step === 2 && (
              <div className="space-y-6">
                {/* Topic Weightings */}
                <section className="rounded-lg border border-[#E5E5E5] bg-white p-4 sm:p-5 dark:border-[#262626] dark:bg-[#111111]">
                  <div className="mb-4 flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
                        Topic Weightings
                      </h2>
                      <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
                        Higher weights prioritize more stories from that beat.
                      </p>
                    </div>
                    {profile.topics.length > 1 && (
                      <button
                        type="button"
                        onClick={resetEqualWeights}
                        className="shrink-0 text-xs font-medium text-[#525252] underline underline-offset-2 hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
                      >
                        Equal split
                      </button>
                    )}
                  </div>

                  <div className="space-y-4">
                    {profile.topics.map((topic) => {
                      const pct = Math.round(topic.weight * 100);
                      return (
                        <div key={topic.name} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-[#111111] dark:text-[#FAFAFA]">
                              {topic.name}
                            </span>
                            <span className="font-mono font-semibold text-[#111111] dark:text-[#FAFAFA] tabular-nums">
                              {pct}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={10}
                            max={85}
                            step={5}
                            disabled={profile.topics.length <= 1}
                            value={pct}
                            onChange={(e) =>
                              updateTopicWeight(topic.name, Number(e.target.value))
                            }
                            aria-label={`${topic.name} weighting`}
                            className="studio-slider w-full disabled:opacity-40"
                          />
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Domestic vs International */}
                <section className="rounded-lg border border-[#E5E5E5] bg-white p-4 sm:p-5 dark:border-[#262626] dark:bg-[#111111]">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
                        Domestic vs. International
                      </h2>
                      <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
                        Control the geographic tilt of your stories.
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-xs font-semibold text-[#111111] dark:text-[#FAFAFA] tabular-nums">
                      {Math.round(profile.geography.us * 100)}% US /{" "}
                      {Math.round(profile.geography.global * 100)}% Global
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {GEO_PRESETS.map((preset) => {
                      const active = Math.abs(profile.geography.us - preset.us) < 0.03;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setUsShare(preset.us)}
                          className={`rounded-md border px-2.5 py-2 text-xs font-medium transition-colors tabular-nums ${
                            active
                              ? "border-[#111111] bg-[#111111] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#0A0A0A]"
                              : "border-[#E5E5E5] bg-white text-[#404040] hover:border-[#A3A3A3] dark:border-[#262626] dark:bg-[#161616] dark:text-[#D4D4D4] dark:hover:border-[#525252]"
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-4">
                    <input
                      type="range"
                      min={10}
                      max={100}
                      step={5}
                      value={Math.round(profile.geography.us * 100)}
                      onChange={(e) => setUsShare(Number(e.target.value) / 100)}
                      aria-label="US percentage share"
                      className="studio-slider w-full"
                    />
                  </div>
                </section>

                {/* Read Length */}
                <section className="rounded-lg border border-[#E5E5E5] bg-white p-4 sm:p-5 dark:border-[#262626] dark:bg-[#111111]">
                  <h2 className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
                    Edition Length
                  </h2>
                  <p className="mt-0.5 text-xs text-[#737373] dark:text-[#A3A3A3]">
                    Every story includes a neutral summary followed by concise analysis.
                  </p>
                  <div className="mt-3 grid grid-cols-3 gap-2.5">
                    {READ_LENGTH_OPTIONS.map((opt) => {
                      const active = profile.format.target_read_minutes === opt.minutes;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => setReadLength(opt.minutes, opt.maxStories)}
                          className={`rounded-lg border p-3 text-left transition-all ${
                            active
                              ? "border-[#111111] bg-white ring-1 ring-[#111111] dark:border-[#FAFAFA] dark:bg-[#111111] dark:ring-[#FAFAFA]"
                              : "border-[#E5E5E5] bg-white hover:border-[#A3A3A3] dark:border-[#262626] dark:bg-[#0A0A0A] dark:hover:border-[#525252]"
                          }`}
                        >
                          <div className="text-xs font-semibold text-[#111111] dark:text-[#FAFAFA]">
                            {opt.label}
                          </div>
                          <div className="mt-0.5 font-mono text-sm font-bold text-[#111111] dark:text-[#FAFAFA] tabular-nums">
                            {opt.minutes} min
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#737373] dark:text-[#A3A3A3]">
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              </div>
            )}

            {/* ================= STEP 3: MARKETS ================= */}
            {step === 3 && (
              <div className="space-y-6">
                {/* Equity Indexes & Macro */}
                <section className="rounded-lg border border-[#E5E5E5] bg-white p-4 sm:p-5 dark:border-[#262626] dark:bg-[#111111]">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
                        Equity Indexes &amp; Rates
                      </h2>
                      <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
                        Shown with prior-close to open moves and 30-day sparklines.
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-[#737373] dark:text-[#A3A3A3] tabular-nums">
                      {profile.markets.indexes.length} selected
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {indexAssets.map((asset) => {
                      const active = profile.markets.indexes.includes(asset.id);
                      return (
                        <button
                          key={asset.id}
                          type="button"
                          onClick={() => toggleAsset(asset.id, "index")}
                          aria-pressed={active}
                          className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2.5 text-left transition-all ${
                            active
                              ? "border-[#111111] bg-white ring-1 ring-[#111111] dark:border-[#FAFAFA] dark:bg-[#111111] dark:ring-[#FAFAFA]"
                              : "border-[#E5E5E5] bg-white hover:border-[#A3A3A3] dark:border-[#262626] dark:bg-[#0A0A0A] dark:hover:border-[#525252]"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-[#111111] dark:text-[#FAFAFA]">
                              {asset.name}
                            </div>
                            <div className="font-mono text-[10px] text-[#737373] dark:text-[#A3A3A3]">
                              {asset.ticker}
                            </div>
                          </div>
                          {active && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-[#111111] dark:text-[#FAFAFA]" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Commodities & Crypto */}
                <section className="rounded-lg border border-[#E5E5E5] bg-white p-4 sm:p-5 dark:border-[#262626] dark:bg-[#111111]">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
                        Commodities &amp; Digital Assets
                      </h2>
                      <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
                        Track oil, natural gas, metals, or major crypto benchmarks.
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-[#737373] dark:text-[#A3A3A3] tabular-nums">
                      {profile.markets.commodities.length} selected
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {commodityAssets.map((asset) => {
                      const active = profile.markets.commodities.includes(asset.id);
                      return (
                        <button
                          key={asset.id}
                          type="button"
                          onClick={() => toggleAsset(asset.id, "commodity")}
                          aria-pressed={active}
                          className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2.5 text-left transition-all ${
                            active
                              ? "border-[#111111] bg-white ring-1 ring-[#111111] dark:border-[#FAFAFA] dark:bg-[#111111] dark:ring-[#FAFAFA]"
                              : "border-[#E5E5E5] bg-white hover:border-[#A3A3A3] dark:border-[#262626] dark:bg-[#0A0A0A] dark:hover:border-[#525252]"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-[#111111] dark:text-[#FAFAFA]">
                              {asset.name}
                            </div>
                            <div className="font-mono text-[10px] text-[#737373] dark:text-[#A3A3A3]">
                              {asset.ticker}
                            </div>
                          </div>
                          {active && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-[#111111] dark:text-[#FAFAFA]" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Editorial Market Modules */}
                <section className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {[
                    {
                      key: "economic_events" as SectionKey,
                      title: "Economic Events",
                      desc: "Fed meetings, CPI/PCE inflation, jobs, GDP, and global central banks.",
                    },
                    {
                      key: "stock_of_the_day" as SectionKey,
                      title: "Stock of the Day",
                      desc: "Highlight the standout mover across your preferred sectors.",
                    },
                  ].map((mod) => {
                    const active = profile.format.sections.includes(mod.key);
                    return (
                      <button
                        key={mod.key}
                        type="button"
                        onClick={() => toggleSection(mod.key)}
                        aria-pressed={active}
                        className={`flex items-start justify-between gap-3 rounded-lg border p-3.5 text-left transition-all ${
                          active
                            ? "border-[#111111] bg-white ring-1 ring-[#111111] dark:border-[#FAFAFA] dark:bg-[#111111] dark:ring-[#FAFAFA]"
                            : "border-[#E5E5E5] bg-white hover:border-[#A3A3A3] dark:border-[#262626] dark:bg-[#0A0A0A] dark:hover:border-[#525252]"
                        }`}
                      >
                        <div>
                          <div className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
                            {mod.title}
                          </div>
                          <p className="mt-1 text-xs leading-snug text-[#737373] dark:text-[#A3A3A3]">
                            {mod.desc}
                          </p>
                        </div>
                        <span
                          className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                            active
                              ? "border-[#111111] bg-[#111111] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#0A0A0A]"
                              : "border-[#D4D4D4] text-transparent dark:border-[#333333]"
                          }`}
                        >
                          <Check className="h-3 w-3" />
                        </span>
                      </button>
                    );
                  })}
                </section>
              </div>
            )}

            {/* ================= STEP 4: EXTRAS (SPORTS, CULTURE, FILTERS) ================= */}
            {step === 4 && (
              <div className="space-y-6">
                {/* Culture & Lifestyle */}
                <section className="rounded-lg border border-[#E5E5E5] bg-white p-4 sm:p-5 dark:border-[#262626] dark:bg-[#111111]">
                  <h2 className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
                    Culture &amp; Science Corner
                  </h2>
                  <p className="mt-0.5 text-xs text-[#737373] dark:text-[#A3A3A3]">
                    Compact high-bar corner items—automatically omitted on quiet days.
                  </p>
                  <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {MISC_CATALOG.map((misc) => {
                      const active = profile.misc_topics.some((m) => m.name === misc.name);
                      return (
                        <button
                          key={misc.name}
                          type="button"
                          onClick={() => toggleMiscBeat(misc.name)}
                          aria-pressed={active}
                          className={`flex items-start justify-between gap-3 rounded-lg border p-3 text-left transition-all ${
                            active
                              ? "border-[#111111] bg-white ring-1 ring-[#111111] dark:border-[#FAFAFA] dark:bg-[#111111] dark:ring-[#FAFAFA]"
                              : "border-[#E5E5E5] bg-white hover:border-[#A3A3A3] dark:border-[#262626] dark:bg-[#0A0A0A] dark:hover:border-[#525252]"
                          }`}
                        >
                          <div>
                            <div className="text-xs font-semibold text-[#111111] dark:text-[#FAFAFA]">
                              {misc.name}
                            </div>
                            <p className="mt-0.5 text-[11px] leading-snug text-[#737373] dark:text-[#A3A3A3]">
                              {misc.tagline}
                            </p>
                          </div>
                          <span
                            className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                              active
                                ? "border-[#111111] bg-[#111111] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#0A0A0A]"
                                : "border-[#D4D4D4] text-transparent dark:border-[#333333]"
                            }`}
                          >
                            <Check className="h-2.5 w-2.5" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Sports Teams */}
                <section className="rounded-lg border border-[#E5E5E5] bg-white p-4 sm:p-5 dark:border-[#262626] dark:bg-[#111111]">
                  <h2 className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
                    Sports Team Recaps
                  </h2>
                  <p className="mt-0.5 text-xs text-[#737373] dark:text-[#A3A3A3]">
                    Add any NFL, NBA, MLB, or NHL teams for major news and prior-day box scores.
                  </p>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      addSportsTeam(teamInput);
                    }}
                    className="mt-3 flex gap-2"
                  >
                    <input
                      type="text"
                      value={teamInput}
                      onChange={(e) => setTeamInput(e.target.value)}
                      placeholder="Type a team (e.g. Philadelphia Eagles)..."
                      className={inputClass}
                    />
                    <button
                      type="submit"
                      disabled={!teamInput.trim()}
                      className="inline-flex h-10 shrink-0 items-center gap-1 rounded-md border border-[#111111] bg-white px-3.5 text-xs font-semibold text-[#111111] transition-colors hover:bg-[#111111] hover:text-white disabled:opacity-40 dark:border-[#FAFAFA] dark:bg-[#141414] dark:text-[#FAFAFA] dark:hover:bg-[#FAFAFA] dark:hover:text-[#0A0A0A]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add</span>
                    </button>
                  </form>

                  {/* Selected teams */}
                  {profile.sports.teams.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {profile.sports.teams.map((team) => (
                        <span
                          key={team}
                          className="inline-flex items-center gap-1.5 rounded-md bg-[#111111] px-2.5 py-1 text-xs font-medium text-white dark:bg-[#FAFAFA] dark:text-[#0A0A0A]"
                        >
                          <span>{team}</span>
                          <button
                            type="button"
                            onClick={() => removeSportsTeam(team)}
                            aria-label={`Remove ${team}`}
                            className="opacity-75 hover:opacity-100"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Quick team suggestions */}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {POPULAR_TEAMS.filter((t) => !profile.sports.teams.includes(t)).map(
                      (team) => (
                        <button
                          key={team}
                          type="button"
                          onClick={() => addSportsTeam(team)}
                          className="rounded-md border border-[#E5E5E5] bg-white px-2.5 py-1 text-[11px] text-[#525252] transition-colors hover:border-[#111111] hover:text-[#111111] dark:border-[#262626] dark:bg-transparent dark:text-[#A3A3A3] dark:hover:border-[#FAFAFA] dark:hover:text-white"
                        >
                          + {team}
                        </button>
                      )
                    )}
                  </div>

                  <div className="mt-4 flex flex-col gap-2 border-t border-[#EFEFEF] pt-3.5 text-xs text-[#404040] dark:border-[#222222] dark:text-[#D4D4D4] sm:flex-row sm:gap-6">
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={profile.sports.include_game_recaps}
                        onChange={(e) =>
                          setProfile((prev) =>
                            normalizeProfile({
                              ...prev,
                              sports: {
                                ...prev.sports,
                                include_game_recaps: e.target.checked,
                              },
                            })
                          )
                        }
                        className="h-4 w-4 rounded accent-[#111111] dark:accent-[#FAFAFA]"
                      />
                      <span>Include prior-day game recaps</span>
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={profile.sports.include_team_sales}
                        onChange={(e) =>
                          setProfile((prev) =>
                            normalizeProfile({
                              ...prev,
                              sports: {
                                ...prev.sports,
                                include_team_sales: e.target.checked,
                              },
                            })
                          )
                        }
                        className="h-4 w-4 rounded accent-[#111111] dark:accent-[#FAFAFA]"
                      />
                      <span>Include franchise sales &amp; ownership deals</span>
                    </label>
                  </div>
                </section>

                {/* Noise Filters */}
                <section className="rounded-lg border border-[#E5E5E5] bg-white p-4 sm:p-5 dark:border-[#262626] dark:bg-[#111111]">
                  <h2 className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
                    Noise Filters
                  </h2>
                  <p className="mt-0.5 text-xs text-[#737373] dark:text-[#A3A3A3]">
                    Topics or story styles the scoring model should automatically drop.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {profile.ignore.map((rule) => (
                      <span
                        key={rule}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E5E5] bg-white px-2.5 py-1 text-xs text-[#404040] dark:border-[#2E2E2E] dark:bg-transparent dark:text-[#D4D4D4]"
                      >
                        <span>{rule}</span>
                        <button
                          type="button"
                          onClick={() => removeIgnoreRule(rule)}
                          aria-label={`Remove filter ${rule}`}
                          className="text-[#737373] hover:text-[#111111] dark:hover:text-white"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      addIgnoreRule(ignoreInput);
                    }}
                    className="mt-3 flex gap-2"
                  >
                    <input
                      type="text"
                      value={ignoreInput}
                      onChange={(e) => setIgnoreInput(e.target.value)}
                      placeholder="Add exclusion (e.g. meme coins, opinion op-eds)..."
                      className={inputClass}
                    />
                    <button
                      type="submit"
                      disabled={!ignoreInput.trim()}
                      className="inline-flex h-10 shrink-0 items-center gap-1 rounded-md border border-[#D4D4D4] bg-white px-3.5 text-xs font-semibold text-[#111111] transition-colors hover:border-[#111111] disabled:opacity-40 dark:border-[#333333] dark:bg-[#141414] dark:text-[#FAFAFA] dark:hover:border-[#FAFAFA]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add</span>
                    </button>
                  </form>
                </section>
              </div>
            )}

            {/* ================= STEP 5: CUSTOM TOPIC EDITORIAL DESK ================= */}
            {step === 5 && (
              <CustomTopicDesk
                profile={profile}
                onUpdateProfile={(next) => setProfile(normalizeProfile(next))}
              />
            )}

            {/* ================= STEP 6: SCHEDULE & LAUNCH ================= */}
            {step === 6 && (
              <div className="space-y-5">
                {/* Edition Details Card */}
                <section className="rounded-lg border border-[#E5E5E5] bg-white p-4 sm:p-6 dark:border-[#262626] dark:bg-[#111111]">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
                        Edition &amp; Schedule
                      </h2>
                      <p className="mt-0.5 text-xs text-[#737373] dark:text-[#A3A3A3]">
                        Personalize your masthead and morning delivery window.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={openPreview}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#D4D4D4] bg-white px-3 py-1.5 text-xs font-medium text-[#111111] transition-colors hover:border-[#111111] dark:border-[#333333] dark:bg-[#181818] dark:text-[#FAFAFA] dark:hover:border-[#FAFAFA] lg:hidden"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Email Preview</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[#111111] dark:text-[#E5E5E5]">
                        Newsletter Title
                      </label>
                      <input
                        type="text"
                        value={profile.newsletter_title}
                        onChange={(e) =>
                          setProfile((prev) => ({
                            ...prev,
                            newsletter_title: e.target.value,
                          }))
                        }
                        placeholder="Morning Briefing"
                        className={inputClass}
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[#111111] dark:text-[#E5E5E5]">
                        Your Name
                      </label>
                      <input
                        type="text"
                        value={profile.user.name}
                        onChange={(e) =>
                          setProfile((prev) => ({
                            ...prev,
                            user: { ...prev.user, name: e.target.value },
                          }))
                        }
                        placeholder="Alex"
                        className={inputClass}
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="mb-1.5 block text-xs font-medium text-[#111111] dark:text-[#E5E5E5]">
                        Delivery Email Address
                      </label>
                      <input
                        type="email"
                        value={profile.user.email}
                        onChange={(e) =>
                          setProfile((prev) => ({
                            ...prev,
                            user: { ...prev.user, email: e.target.value },
                          }))
                        }
                        placeholder="you@example.com"
                        className={inputClass}
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[#111111] dark:text-[#E5E5E5]">
                        Cadence
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {[
                          { label: "US trading days", weekdaysOnly: true },
                          { label: "Every day", weekdaysOnly: false },
                        ].map((opt) => {
                          const active = profile.delivery.weekdays_only === opt.weekdaysOnly;
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              onClick={() =>
                                setProfile((prev) => ({
                                  ...prev,
                                  delivery: {
                                    ...prev.delivery,
                                    weekdays_only: opt.weekdaysOnly,
                                  },
                                }))
                              }
                              className={`h-10 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                                active
                                  ? "border-[#111111] bg-[#111111] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#0A0A0A]"
                                  : "border-[#D4D4D4] bg-white text-[#404040] hover:border-[#111111] dark:border-[#333333] dark:bg-[#141414] dark:text-[#D4D4D4]"
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-[#111111] dark:text-[#E5E5E5]">
                          Send Time
                        </label>
                        <select
                          value={
                            DELIVERY_TIMES.some((t) => t.value === profile.delivery.time_et)
                              ? profile.delivery.time_et
                              : "10:30"
                          }
                          onChange={(e) =>
                            setProfile((prev) => ({
                              ...prev,
                              delivery: { ...prev.delivery, time_et: e.target.value },
                            }))
                          }
                          className={inputClass}
                        >
                          {DELIVERY_TIMES.map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-[#111111] dark:text-[#E5E5E5]">
                          Timezone
                        </label>
                        <select
                          value={
                            TIMEZONES.some((tz) => tz.value === profile.user.timezone)
                              ? profile.user.timezone
                              : "America/Chicago"
                          }
                          onChange={(e) =>
                            setProfile((prev) => ({
                              ...prev,
                              user: { ...prev.user, timezone: e.target.value },
                            }))
                          }
                          className={inputClass}
                        >
                          {TIMEZONES.map((tz) => (
                            <option key={tz.value} value={tz.value}>
                              {tz.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                </section>

                {/* GitHub Provisioning Card */}
                <DeployRepoCard
                  profile={profile}
                  hideEmailField
                  onUpdateEmail={(email) =>
                    setProfile((prev) => ({
                      ...prev,
                      user: { ...prev.user, email },
                    }))
                  }
                  onOpenPreview={openPreview}
                  onBeforeOAuthRedirect={() => persistDraft(6)}
                  oauthError={githubError}
                />
              </div>
            )}

            {/* Clean Step Navigation Bar */}
            <div className="mt-7 flex items-center justify-between gap-3 border-t border-[#EFEFEF] pt-5 dark:border-[#222222]">
              <div className="flex items-center gap-3">
                {step > 1 ? (
                  <button
                    type="button"
                    onClick={() => goToStep(step - 1)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-md border border-[#E5E5E5] bg-white px-3.5 text-sm font-medium text-[#111111] transition-colors hover:border-[#A3A3A3] hover:bg-[#FAFAFA] dark:border-[#262626] dark:bg-[#141414] dark:text-[#FAFAFA] dark:hover:border-[#525252]"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    <span>Back</span>
                  </button>
                ) : (
                  <span className="text-xs text-[#737373] dark:text-[#A3A3A3] tabular-nums">
                    {profile.topics.length} topic{profile.topics.length === 1 ? "" : "s"} selected
                  </span>
                )}

                {step > 1 && (
                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#737373] transition-colors hover:text-[#111111] dark:text-[#737373] dark:hover:text-[#D4D4D4]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span className="hidden sm:inline">Reset</span>
                  </button>
                )}
              </div>

              {step < 6 && (
                <div className="flex items-center gap-2">
                  {(step === 4 || step === 5) && (
                    <button
                      type="button"
                      onClick={() => goToStep(step + 1)}
                      className="inline-flex h-10 items-center px-3 text-xs font-medium text-[#737373] transition-colors hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
                    >
                      Skip
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => goToStep(step + 1)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-md bg-[#111111] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#262626] dark:bg-[#FAFAFA] dark:text-[#0A0A0A] dark:hover:bg-[#E5E5E5]"
                  >
                    <span>{step === 5 ? "Continue to Launch" : "Continue"}</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right Sticky Live Edition Preview (Desktop) */}
          <aside className="hidden lg:sticky lg:top-20 lg:col-span-5 lg:block">
            <LiveEditionPreview
              profile={profile}
              onOpenFullPreview={openPreview}
            />
          </aside>
        </div>
      </main>

      <SiteFooter />

      <EmailPreviewModal
        open={previewOpen}
        html={previewHtml}
        loading={previewLoading}
        title={profile.newsletter_title}
        onClose={() => setPreviewOpen(false)}
      />
    </div>
  );
}
