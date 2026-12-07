"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  LayoutDashboard,
  Plus,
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
import { PasswordlessAuthCard } from "./PasswordlessAuthCard";
import { SiteFooter } from "./SiteFooter";
import { ThemeToggle } from "./ThemeToggle";

const DRAFT_STORAGE_KEY = "briefing_studio_onboarding_v2";

const STEPS = [
  { id: 1, short: "Topics", question: "What should we cover?" },
  { id: 2, short: "Balance", question: "Set your balance." },
  { id: 3, short: "Markets", question: "Track any markets?" },
  { id: 4, short: "Extras", question: "Any sports or culture?" },
  { id: 5, short: "Custom", question: "Anything we missed?" },
  { id: 6, short: "Launch", question: "Ready to launch." },
] as const;

const GEO_PRESETS = [
  { label: "90% US", us: 0.9 },
  { label: "70% US", us: 0.7 },
  { label: "50 / 50", us: 0.5 },
  { label: "30% US", us: 0.3 },
];

const READ_LENGTHS = [
  { label: "3 min", minutes: 3, maxStories: 3 },
  { label: "5 min", minutes: 5, maxStories: 5 },
  { label: "8 min", minutes: 8, maxStories: 7 },
];

const QUICK_TEAMS = [
  "Kansas City Chiefs",
  "Los Angeles Lakers",
  "New York Yankees",
  "Dallas Cowboys",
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

const SEGMENT_SHADES = [
  "bg-[#18181B] dark:bg-[#FAFAFA]",
  "bg-[#A8A29E] dark:bg-[#64748B]",
  "bg-[#475569] dark:bg-[#D6D3D1]",
  "bg-[#D6D3D1] dark:bg-[#44403C]",
  "bg-[#78716C] dark:bg-[#94A3B8]",
  "bg-[#CBD5E1] dark:bg-[#78716C]",
];

export function OnboardingWizard() {
  const searchParams = useSearchParams();
  const githubConnected = searchParams.get("githubConnected");
  const githubError = searchParams.get("githubError");

  const [step, setStep] = useState<number>(1);
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const [maxVisitedStep, setMaxVisitedStep] = useState<number>(1);
  const [profile, setProfile] = useState<NewsletterProfile>(() => createDefaultProfile());
  const [hydrated, setHydrated] = useState(false);

  const [teamInput, setTeamInput] = useState("");
  const [sliderValues, setSliderValues] = useState<Record<string, number>>({});
  const [isDraggingSlider, setIsDraggingSlider] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [showSelfHost, setShowSelfHost] = useState(Boolean(githubConnected || githubError));

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          step?: number;
          maxVisitedStep?: number;
          profile?: NewsletterProfile;
        };
        if (parsed.profile) setProfile(normalizeProfile(parsed.profile));
        if (typeof parsed.maxVisitedStep === "number") {
          setMaxVisitedStep(Math.min(6, Math.max(1, parsed.maxVisitedStep)));
        }
        if (typeof parsed.step === "number") {
          setStep(Math.min(6, Math.max(1, parsed.step)));
        }
      }
    } catch {
      // ignore
    }
    if (githubConnected || githubError) {
      setStep(6);
      setMaxVisitedStep(6);
      setShowSelfHost(true);
    } else {
      try {
        const detectedTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (detectedTz) {
          setProfile((prev) => ({
            ...prev,
            user: { ...prev.user, timezone: prev.user.timezone || detectedTz },
          }));
        }
      } catch {
        // ignore
      }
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
    const timer = window.setTimeout(() => persistDraft(), 250);
    return () => window.clearTimeout(timer);
  }, [hydrated, persistDraft]);

  const goToStep = useCallback(
    (next: number) => {
      const clamped = Math.min(6, Math.max(1, next));
      setDirection(clamped >= step ? "forward" : "back");
      setStep(clamped);
      setMaxVisitedStep((prev) => Math.max(prev, clamped));
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [step]
  );

  // Keyboard flow: Enter advances smoothly on Steps 1-4 when not typing in a field
  useEffect(() => {
    if (previewOpen || step >= 5) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || tag === "button") {
        return;
      }
      e.preventDefault();
      goToStep(step + 1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [step, previewOpen, goToStep]);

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

  const toggleTopic = (topicName: string) => {
    setProfile((prev) => {
      const exists = prev.topics.some((t) => t.name === topicName);
      if (exists) {
        if (prev.topics.length <= 1) return prev;
        return normalizeProfile({
          ...prev,
          topics: prev.topics.filter((t) => t.name !== topicName),
        });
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
          { name: topicName, weight: addedWeight, focus: cat?.defaultFocus || [] },
        ],
      });
    });
  };

  const getSliderValue = (topicName: string, fallbackWeight: number) =>
    sliderValues[topicName] ?? Math.round(fallbackWeight * 100);

  const commitSliderWeights = useCallback((nextSliders: Record<string, number>) => {
    setProfile((prev) => {
      const total = prev.topics.reduce(
        (acc, t) => acc + Math.max(0, nextSliders[t.name] ?? Math.round(t.weight * 100)),
        0
      );
      return normalizeProfile({
        ...prev,
        topics: prev.topics.map((t) => {
          const raw = nextSliders[t.name] ?? Math.round(t.weight * 100);
          return {
            ...t,
            weight: total > 0 ? Math.max(0.01, raw / total) : 1 / prev.topics.length,
          };
        }),
      });
    });
  }, []);

  const updateTopicWeight = (topicName: string, targetPct: number) => {
    const val = Math.min(100, Math.max(0, Math.round(targetPct)));
    setSliderValues((prev) => {
      const next: Record<string, number> = { ...prev };
      for (const t of profile.topics) {
        if (next[t.name] === undefined) {
          next[t.name] = Math.round(t.weight * 100);
        }
      }
      next[topicName] = val;
      return next;
    });
  };

  // Sync normalized weights to profile cleanly once dragging pauses/ends
  useEffect(() => {
    if (Object.keys(sliderValues).length === 0) return;
    if (isDraggingSlider) return;
    commitSliderWeights(sliderValues);
  }, [sliderValues, isDraggingSlider, commitSliderWeights]);

  const resetEqualWeights = () => {
    const equalPct = Math.round(100 / Math.max(1, profile.topics.length));
    const nextSliders: Record<string, number> = {};
    for (const t of profile.topics) {
      nextSliders[t.name] = equalPct;
    }
    setIsDraggingSlider(false);
    setSliderValues(nextSliders);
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
    setProfile((prev) =>
      normalizeProfile({ ...prev, geography: { us, global: Number((1 - us).toFixed(2)) } })
    );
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
      const hasAny = nextMarkets.indexes.length + nextMarkets.commodities.length > 0;
      let nextSections = [...prev.format.sections];
      if (hasAny && !nextSections.includes("market_snapshot")) {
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
      return normalizeProfile({
        ...prev,
        format: {
          ...prev.format,
          sections: exists
            ? prev.format.sections.filter((s) => s !== sectionKey)
            : [...prev.format.sections, sectionKey],
        },
      });
    });
  };

  const toggleMiscBeat = (name: string) => {
    setProfile((prev) => {
      const exists = prev.misc_topics.some((m) => m.name === name);
      return normalizeProfile({
        ...prev,
        misc_topics: exists
          ? prev.misc_topics.filter((m) => m.name !== name)
          : [...prev.misc_topics, { name, focus: [] }],
      });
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

  const currentStep = STEPS[step - 1];
  const progressPct = (step / STEPS.length) * 100;
  const indexAssets = MARKET_ASSETS.filter((a) => a.group === "index");
  const commodityAssets = MARKET_ASSETS.filter((a) => a.group === "commodity");

  const weightsAreUnequal =
    profile.topics.length > 1 &&
    profile.topics.some((t) => {
      const val = getSliderValue(t.name, t.weight);
      const firstVal = getSliderValue(profile.topics[0].name, profile.topics[0].weight);
      return Math.abs(val - firstVal) > 1;
    });

  const hasExtras =
    profile.misc_topics.length > 0 || profile.sports.teams.length > 0;
  const standardTopicNames = new Set(TOPIC_CATALOG.map((t) => t.name.toLowerCase()));
  const standardMiscNames = new Set(MISC_CATALOG.map((m) => m.name.toLowerCase()));
  const hasCustomTopic =
    profile.topics.some((t) => !standardTopicNames.has(t.name.toLowerCase())) ||
    profile.misc_topics.some((m) => !standardMiscNames.has(m.name.toLowerCase()));
  const showSkip =
    (step === 3 &&
      profile.markets.indexes.length === 0 &&
      profile.markets.commodities.length === 0) ||
    (step === 4 && !hasExtras) ||
    (step === 5 && !hasCustomTopic);

  const pillClass = (active: boolean) =>
    `inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-medium transition-all duration-150 active:scale-[0.96] ${
      active
        ? "border-[#D4D4D4] bg-[#E5E5E5] text-[#111111] dark:border-white dark:bg-white dark:text-[#0A0A0A]"
        : "border-[#E5E5E5] bg-white text-[#404040] hover:border-[#A3A3A3] hover:text-[#111111] dark:border-[#262626] dark:bg-transparent dark:text-[#D4D4D4] dark:hover:border-[#525252] dark:hover:text-white"
    }`;

  const inputClass =
    "h-11 w-full rounded-lg border border-[#D4D4D4] bg-neutral-100/75 px-3.5 text-[16px] sm:text-sm text-[#111111] caret-[#111111] placeholder:text-[#737373] transition-colors focus:border-[#111111] focus:bg-neutral-100 focus:outline-none dark:border-[#333333] dark:bg-neutral-900/75 dark:text-[#FAFAFA] dark:caret-[#FAFAFA] dark:placeholder:text-[#737373] dark:focus:border-white dark:focus:bg-neutral-900";

  return (
    <div className="flex min-h-[100dvh] flex-col overflow-x-hidden bg-white text-[#111111] dark:bg-[#0A0A0A] dark:text-[#FAFAFA] transition-colors">
      {/* Silky top progress line */}
      <div className="fixed inset-x-0 top-0 z-40 h-[2px] bg-[#F0F0F0] dark:bg-[#1A1A1A]">
        <div
          className="h-full bg-[#111111] transition-[width] duration-200 ease-out dark:bg-white"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Zero-noise Top Header */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md dark:bg-[#0A0A0A]/90">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-3 px-5">
          <button
            type="button"
            onClick={() => goToStep(1)}
            className="text-sm font-semibold tracking-tight text-[#111111] transition-opacity hover:opacity-75 dark:text-[#FAFAFA]"
          >
            Briefing Studio
          </button>

          {/* Quiet Desktop Steps */}
          <nav aria-label="Steps" className="hidden items-center gap-4 md:flex">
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
                  className={`inline-flex items-center gap-1.5 text-xs transition-colors ${
                    isActive
                      ? "font-medium text-[#111111] dark:text-[#FAFAFA]"
                      : isDone
                      ? "text-[#737373] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
                      : "cursor-default text-[#A3A3A3] dark:text-[#525252]"
                  }`}
                >
                  <span
                    className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums transition-all duration-200 ${
                      isActive
                        ? "bg-[#E5E5E5] text-[#111111] dark:bg-white dark:text-[#0A0A0A]"
                        : isDone
                        ? "border border-[#D4D4D4] text-[#525252] dark:border-[#404040] dark:text-[#A3A3A3]"
                        : "text-[#A3A3A3] dark:text-[#525252]"
                    }`}
                  >
                    {isDone ? <Check className="animate-check-pop h-3 w-3" /> : s.id}
                  </span>
                  <span>{s.short}</span>
                </button>
              );
            })}
          </nav>

          {/* Ghost Controls: Sign In + Dashboard + Preview + Theme Toggle */}
          <div className="flex items-center gap-1">
            <Link
              href="/login"
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-[#737373] transition-all hover:bg-[#F5F5F5] hover:text-[#111111] active:scale-95 dark:text-[#A3A3A3] dark:hover:bg-[#1C1C1C] dark:hover:text-white"
            >
              <span>Sign in</span>
            </Link>
            <Link
              href="/dashboard"
              onClick={() => {
                persistDraft();
                try {
                  localStorage.setItem(
                    "briefing_studio_dashboard_profile_v1",
                    JSON.stringify(profile)
                  );
                } catch {
                  // ignore
                }
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-[#737373] transition-all hover:bg-[#F5F5F5] hover:text-[#111111] active:scale-95 dark:text-[#A3A3A3] dark:hover:bg-[#1C1C1C] dark:hover:text-white"
            >
              <LayoutDashboard className="h-3.5 w-3.5" />
              <span>Dashboard</span>
            </Link>
            <button
              type="button"
              onClick={openPreview}
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-[#737373] transition-all hover:bg-[#F5F5F5] hover:text-[#111111] active:scale-95 dark:text-[#A3A3A3] dark:hover:bg-[#1C1C1C] dark:hover:text-white"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Preview</span>
            </button>
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Single Centered Focus Canvas */}
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-5 py-8 sm:py-14">
        <div
          key={step}
          className={`w-full space-y-8 ${
            direction === "forward" ? "animate-step-forward" : "animate-step-back"
          }`}
        >
          {/* Question */}
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-[#A3A3A3] dark:text-[#737373] tabular-nums md:hidden">
              {step} / {STEPS.length}
            </p>
            <h1 className="font-serif text-3xl font-bold tracking-tight text-[#111111] dark:text-[#FAFAFA] sm:text-4xl">
              {currentStep.question}
            </h1>
          </div>

          {/* ================= STEP 1: TOPICS ================= */}
          {step === 1 && (
            <div className="flex flex-wrap gap-2.5">
              {TOPIC_CATALOG.map((topic) => {
                const selected = profile.topics.some((t) => t.name === topic.name);
                return (
                  <button
                    key={topic.name}
                    type="button"
                    onClick={() => toggleTopic(topic.name)}
                    aria-pressed={selected}
                    className={pillClass(selected)}
                  >
                    <span>{topic.name}</span>
                    {selected && <Check className="animate-check-pop h-3.5 w-3.5" />}
                  </button>
                );
              })}
            </div>
          )}

          {/* ================= STEP 2: BALANCE ================= */}
          {step === 2 && (
            <div className="space-y-8">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
                    Weights
                  </span>
                  {weightsAreUnequal && (
                    <button
                      type="button"
                      onClick={resetEqualWeights}
                      className="text-xs text-[#737373] underline underline-offset-2 transition-colors hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
                    >
                      Reset equal
                    </button>
                  )}
                </div>

                {/* Live 1:1 proportional stacked bar */}
                {profile.topics.length > 1 && (
                  <div className="flex h-2.5 w-full gap-1 overflow-hidden rounded-full">
                    {profile.topics.map((topic, idx) => {
                      const rawVal = getSliderValue(topic.name, topic.weight);
                      const allZero = profile.topics.every(
                        (t) => getSliderValue(t.name, t.weight) === 0
                      );
                      const flexVal = allZero ? 1 : Math.max(0.001, rawVal);
                      return (
                        <div
                          key={topic.name}
                          className={`h-full rounded-full ${
                            isDraggingSlider ? "" : "transition-[flex-grow] duration-200 ease-out"
                          } ${SEGMENT_SHADES[idx % SEGMENT_SHADES.length]}`}
                          style={{ flexGrow: flexVal, flexBasis: 0 }}
                          title={`${topic.name}: ${rawVal}%`}
                        />
                      );
                    })}
                  </div>
                )}

                <div className="space-y-4 pt-1">
                  {profile.topics.map((topic, idx) => {
                    const sliderPct = getSliderValue(topic.name, topic.weight);
                    return (
                      <div key={topic.name} className="space-y-1.5">
                        <div className="flex items-center justify-between text-sm">
                          <span className="inline-flex items-center gap-2 font-medium text-[#111111] dark:text-[#FAFAFA]">
                            {profile.topics.length > 1 && (
                              <span
                                className={`h-2 w-2 rounded-full ${
                                  SEGMENT_SHADES[idx % SEGMENT_SHADES.length]
                                }`}
                              />
                            )}
                            <span>{topic.name}</span>
                          </span>
                          <span className="font-mono text-xs text-[#525252] dark:text-[#A3A3A3] tabular-nums">
                            {sliderPct}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={sliderPct}
                          onPointerDown={() => setIsDraggingSlider(true)}
                          onPointerUp={() => setIsDraggingSlider(false)}
                          onPointerCancel={() => setIsDraggingSlider(false)}
                          onBlur={() => setIsDraggingSlider(false)}
                          onChange={(e) => updateTopicWeight(topic.name, Number(e.target.value))}
                          aria-label={`${topic.name} weight`}
                          className="studio-slider w-full"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <span className="block text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
                  Region
                </span>
                <div className="flex flex-wrap gap-2">
                  {GEO_PRESETS.map((g) => {
                    const active = Math.abs(profile.geography.us - g.us) < 0.03;
                    return (
                      <button
                        key={g.label}
                        type="button"
                        onClick={() => setUsShare(g.us)}
                        className={pillClass(active)}
                      >
                        {g.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <span className="block text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
                  Length
                </span>
                <div className="flex flex-wrap gap-2">
                  {READ_LENGTHS.map((opt) => {
                    const active = profile.format.target_read_minutes === opt.minutes;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => setReadLength(opt.minutes, opt.maxStories)}
                        className={pillClass(active)}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ================= STEP 3: MARKETS ================= */}
          {step === 3 && (
            <div className="space-y-6">
              <div className="space-y-2.5">
                <span className="block text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
                  Indexes &amp; rates
                </span>
                <div className="flex flex-wrap gap-2">
                  {indexAssets.map((a) => {
                    const active = profile.markets.indexes.includes(a.id);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => toggleAsset(a.id, "index")}
                        aria-pressed={active}
                        className={pillClass(active)}
                      >
                        <span>{a.name}</span>
                        {active && <Check className="animate-check-pop h-3.5 w-3.5" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <span className="block text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
                  Commodities &amp; crypto
                </span>
                <div className="flex flex-wrap gap-2">
                  {commodityAssets.map((a) => {
                    const active = profile.markets.commodities.includes(a.id);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => toggleAsset(a.id, "commodity")}
                        aria-pressed={active}
                        className={pillClass(active)}
                      >
                        <span>{a.name}</span>
                        {active && <Check className="animate-check-pop h-3.5 w-3.5" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <span className="block text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
                  Extras
                </span>
                <div className="flex flex-wrap gap-2">
                  {[
                    { key: "economic_events" as SectionKey, label: "Economic Events" },
                    { key: "stock_of_the_day" as SectionKey, label: "Stock of the Day" },
                  ].map((mod) => {
                    const active = profile.format.sections.includes(mod.key);
                    return (
                      <button
                        key={mod.key}
                        type="button"
                        onClick={() => toggleSection(mod.key)}
                        aria-pressed={active}
                        className={pillClass(active)}
                      >
                        <span>{mod.label}</span>
                        {active && <Check className="animate-check-pop h-3.5 w-3.5" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ================= STEP 4: EXTRAS ================= */}
          {step === 4 && (
            <div className="space-y-7">
              <div className="space-y-2.5">
                <span className="block text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
                  Culture
                </span>
                <div className="flex flex-wrap gap-2">
                  {MISC_CATALOG.map((misc) => {
                    const active = profile.misc_topics.some((m) => m.name === misc.name);
                    return (
                      <button
                        key={misc.name}
                        type="button"
                        onClick={() => toggleMiscBeat(misc.name)}
                        aria-pressed={active}
                        className={pillClass(active)}
                      >
                        <span>{misc.name}</span>
                        {active && <Check className="animate-check-pop h-3.5 w-3.5" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3">
                <span className="block text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
                  Sports teams
                </span>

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
                    placeholder="Add any NFL, NBA, MLB, or NHL team..."
                    className="h-11 flex-1 rounded-full border border-[#D4D4D4] bg-neutral-100/75 px-4 text-[16px] sm:text-sm text-[#111111] caret-[#111111] placeholder:text-[#737373] transition-colors focus:border-[#111111] focus:bg-neutral-100 focus:outline-none dark:border-[#333333] dark:bg-neutral-900/75 dark:text-[#FAFAFA] dark:caret-[#FAFAFA] dark:placeholder:text-[#737373] dark:focus:border-white dark:focus:bg-neutral-900"
                  />
                  <button
                    type="submit"
                    disabled={!teamInput.trim()}
                    aria-label="Add team"
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#111111] bg-white text-[#111111] transition-all hover:bg-[#111111] hover:text-white active:scale-95 disabled:opacity-30 dark:border-white dark:bg-[#0A0A0A] dark:text-white dark:hover:bg-white dark:hover:text-[#0A0A0A]"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </form>

                {profile.sports.teams.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {profile.sports.teams.map((team) => (
                      <span
                        key={team}
                        className="animate-check-pop inline-flex items-center gap-1.5 rounded-full border border-[#D4D4D4] bg-[#E5E5E5] px-3.5 py-1.5 text-xs font-medium text-[#111111] dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                      >
                        <span>{team}</span>
                        <button
                          type="button"
                          onClick={() => removeSportsTeam(team)}
                          aria-label={`Remove ${team}`}
                          className="opacity-65 transition-opacity hover:opacity-100"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {QUICK_TEAMS.filter((t) => !profile.sports.teams.includes(t)).map((team) => (
                    <button
                      key={team}
                      type="button"
                      onClick={() => addSportsTeam(team)}
                      className="rounded-full border border-[#E5E5E5] px-3 py-1 text-xs text-[#737373] transition-all hover:border-[#A3A3A3] hover:text-[#111111] active:scale-[0.96] dark:border-[#262626] dark:text-[#A3A3A3] dark:hover:border-[#525252] dark:hover:text-white"
                    >
                      + {team}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ================= STEP 5: CUSTOM TOPIC ================= */}
          {step === 5 && (
            <CustomTopicDesk
              profile={profile}
              onUpdateProfile={(next) => setProfile(normalizeProfile(next))}
            />
          )}

          {/* ================= STEP 6: LAUNCH ================= */}
          {step === 6 && (
            <div className="space-y-6">
              <div className="space-y-4">
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
                      Name
                    </label>
                    <input
                      type="text"
                      value={profile.user.name}
                      onChange={(e) => {
                        const name = e.target.value;
                        const trimmed = name.trim();
                        setProfile((prev) => ({
                          ...prev,
                          newsletter_title: trimmed
                            ? `${trimmed.split(/\s+/)[0]}'s Daily Briefing`
                            : "Daily Briefing",
                          user: { ...prev.user, name },
                        }));
                      }}
                      placeholder="Alex"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#737373] dark:text-[#A3A3A3]">
                      Email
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
                </div>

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
                          setProfile((prev) => ({
                            ...prev,
                            delivery: { ...prev.delivery, weekdays_only: opt.weekdaysOnly },
                          }))
                        }
                        className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all active:scale-[0.96] ${
                          active
                            ? "border-[#D4D4D4] bg-[#E5E5E5] text-[#111111] dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                            : "border-[#E5E5E5] text-[#525252] hover:border-[#A3A3A3] dark:border-[#262626] dark:text-[#A3A3A3]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}

                  <select
                    value={
                      DELIVERY_TIMES.some(
                        (t) => t.value === (profile.delivery.time_local || profile.delivery.time_et)
                      )
                        ? profile.delivery.time_local || profile.delivery.time_et
                        : "08:00"
                    }
                    onChange={(e) =>
                      setProfile((prev) => ({
                        ...prev,
                        delivery: {
                          ...prev.delivery,
                          time_et: e.target.value,
                          time_local: e.target.value,
                        },
                      }))
                    }
                    aria-label="Local delivery time"
                    className="h-8 rounded-full border border-[#E5E5E5] bg-transparent px-3 text-xs font-medium text-[#111111] focus:border-[#111111] focus:outline-none dark:border-[#262626] dark:text-[#FAFAFA] dark:focus:border-white"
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

                  <select
                    value={profile.user.timezone || "America/New_York"}
                    onChange={(e) =>
                      setProfile((prev) => ({
                        ...prev,
                        user: { ...prev.user, timezone: e.target.value },
                      }))
                    }
                    aria-label="Timezone"
                    className="h-8 max-w-[180px] rounded-full border border-[#E5E5E5] bg-transparent px-3 text-xs font-medium text-[#111111] focus:border-[#111111] focus:outline-none dark:border-[#262626] dark:text-[#FAFAFA] dark:focus:border-white"
                  >
                    {Array.from(
                      new Set([
                        profile.user.timezone || "America/New_York",
                        ...COMMON_TIMEZONES,
                      ])
                    ).map((tz) => (
                      <option
                        key={tz}
                        value={tz}
                        className="bg-white text-[#111111] dark:bg-[#111111] dark:text-[#FAFAFA]"
                      >
                        {tz.replace("_", " ")}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Primary zero-external-login signup + double opt-in */}
              <PasswordlessAuthCard
                mode="subscribe"
                profile={profile}
                hideEmailField
                redirectTo="/dashboard"
              />

              {/* Optional power-user self-host escape hatch */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowSelfHost((v) => !v)}
                  className="text-[11px] text-[#737373] underline underline-offset-2 transition-colors hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
                >
                  {showSelfHost
                    ? "Hide self-hosted GitHub option"
                    : "Prefer to self-host on your own GitHub repo?"}
                </button>
                {showSelfHost && (
                  <div className="mt-4">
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
              </div>
            </div>
          )}

          {/* Clean Action Row */}
          <div className="flex items-center justify-between pt-4">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => goToStep(step - 1)}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[#737373] transition-all hover:text-[#111111] active:scale-[0.97] dark:text-[#A3A3A3] dark:hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Back</span>
              </button>
            ) : (
              <span />
            )}

            {step < 6 && (
              <div className="flex items-center gap-4">
                {showSkip && (
                  <button
                    type="button"
                    onClick={() => goToStep(step + 1)}
                    className="text-sm font-medium text-[#737373] transition-colors hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
                  >
                    Skip
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => goToStep(step + 1)}
                  className="inline-flex h-11 items-center gap-2 rounded-full border border-[#111111] bg-white px-6 text-sm font-medium text-[#111111] transition-all hover:bg-[#111111] hover:text-white active:scale-[0.97] active:bg-[#111111] active:text-white dark:border-white dark:bg-[#0A0A0A] dark:text-white dark:hover:bg-white dark:hover:text-[#0A0A0A] dark:active:bg-white dark:active:text-[#0A0A0A]"
                >
                  <span>Continue</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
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
