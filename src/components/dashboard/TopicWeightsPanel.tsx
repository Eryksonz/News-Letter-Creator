"use client";

import { useState } from "react";
import {
  Check,
  ChevronDown,
  Globe,
  Lock,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import { TOPIC_CATALOG, normalizeProfile } from "@/lib/catalog";
import type { NewsletterProfile } from "@/lib/types";
import { CustomTopicDesk } from "@/components/CustomTopicDesk";

interface TopicWeightsPanelProps {
  profile: NewsletterProfile;
  onChangeProfile: (next: NewsletterProfile) => void;
}

const SEGMENT_SHADES = [
  "bg-[#171717] dark:bg-[#FAFAFA]",
  "bg-[#525252] dark:bg-[#BDBDBD]",
  "bg-[#8A8A8A] dark:bg-[#7A7A7A]",
  "bg-[#B5B5B5] dark:bg-[#4D4D4D]",
  "bg-[#D4D4D4] dark:bg-[#333333]",
];

const GEO_PRESETS = [
  { label: "90% US", us: 0.9 },
  { label: "70% US", us: 0.7 },
  { label: "50 / 50", us: 0.5 },
  { label: "30% US", us: 0.3 },
  { label: "10% US", us: 0.1 },
];

const STANDARD_TOPIC_SET = new Set(TOPIC_CATALOG.map((t) => t.name.toLowerCase()));

export function TopicWeightsPanel({
  profile,
  onChangeProfile,
}: TopicWeightsPanelProps) {
  const [lockedTopics, setLockedTopics] = useState<Set<string>>(() => new Set());
  const [expandedTopic, setExpandedTopic] = useState<string | null>(null);
  const [newFocusDraft, setNewFocusDraft] = useState<Record<string, string>>({});
  const [newTermDraft, setNewTermDraft] = useState<Record<string, string>>({});
  const [customName, setCustomName] = useState("");
  const [customTerms, setCustomTerms] = useState("");
  const [showAiDesk, setShowAiDesk] = useState(false);
  const [ignoreInput, setIgnoreInput] = useState("");

  const toggleLock = (name: string) => {
    setLockedTopics((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const updateTopicWeight = (topicName: string, targetPct: number) => {
    if (profile.topics.length <= 1) return;

    const lockedOthers = profile.topics.filter(
      (t) => t.name !== topicName && lockedTopics.has(t.name)
    );
    const unlockedOthers = profile.topics.filter(
      (t) => t.name !== topicName && !lockedTopics.has(t.name)
    );

    const lockedSum = lockedOthers.reduce((acc, t) => acc + t.weight, 0);
    const maxAllowed = Math.max(0.05, 1 - lockedSum - unlockedOthers.length * 0.05);
    const targetWeight = Math.min(maxAllowed, Math.max(0.05, targetPct / 100));

    if (unlockedOthers.length === 0) {
      // If every other topic is locked, rebalance all other topics proportionally
      const allOthers = profile.topics.filter((t) => t.name !== topicName);
      const othersSum = allOthers.reduce((acc, t) => acc + t.weight, 0) || 1;
      const remainder = Math.max(0.05, 1 - targetWeight);
      onChangeProfile(
        normalizeProfile({
          ...profile,
          topics: profile.topics.map((t) =>
            t.name === topicName
              ? { ...t, weight: targetWeight }
              : { ...t, weight: (t.weight / othersSum) * remainder }
          ),
        })
      );
      return;
    }

    const remainderForUnlocked = Math.max(0.05 * unlockedOthers.length, 1 - lockedSum - targetWeight);
    const unlockedSum = unlockedOthers.reduce((acc, t) => acc + t.weight, 0) || 1;

    onChangeProfile(
      normalizeProfile({
        ...profile,
        topics: profile.topics.map((t) => {
          if (t.name === topicName) return { ...t, weight: targetWeight };
          if (lockedTopics.has(t.name)) return t;
          return { ...t, weight: (t.weight / unlockedSum) * remainderForUnlocked };
        }),
      })
    );
  };

  const resetEqualWeights = () => {
    const equal = 1 / profile.topics.length;
    setLockedTopics(new Set());
    onChangeProfile(
      normalizeProfile({
        ...profile,
        topics: profile.topics.map((t) => ({ ...t, weight: equal })),
      })
    );
  };

  const toggleCatalogTopic = (topicName: string) => {
    const exists = profile.topics.some(
      (t) => t.name.toLowerCase() === topicName.toLowerCase()
    );
    if (exists) {
      if (profile.topics.length <= 1) return;
      setLockedTopics((prev) => {
        const next = new Set(prev);
        next.delete(topicName);
        return next;
      });
      onChangeProfile(
        normalizeProfile({
          ...profile,
          topics: profile.topics.filter(
            (t) => t.name.toLowerCase() !== topicName.toLowerCase()
          ),
        })
      );
      return;
    }
    const cat = TOPIC_CATALOG.find((c) => c.name === topicName);
    const addedWeight = 1 / (profile.topics.length + 1);
    const scaled = profile.topics.map((t) => ({
      ...t,
      weight: t.weight * (1 - addedWeight),
    }));
    onChangeProfile(
      normalizeProfile({
        ...profile,
        topics: [
          ...scaled,
          {
            name: topicName,
            weight: addedWeight,
            focus: cat?.defaultFocus || [],
          },
        ],
      })
    );
  };

  const addFocusBullet = (topicName: string) => {
    const val = (newFocusDraft[topicName] || "").trim();
    if (!val) return;
    onChangeProfile(
      normalizeProfile({
        ...profile,
        topics: profile.topics.map((t) =>
          t.name === topicName
            ? { ...t, focus: Array.from(new Set([...(t.focus || []), val])) }
            : t
        ),
      })
    );
    setNewFocusDraft((prev) => ({ ...prev, [topicName]: "" }));
  };

  const removeFocusBullet = (topicName: string, idx: number) => {
    onChangeProfile(
      normalizeProfile({
        ...profile,
        topics: profile.topics.map((t) =>
          t.name === topicName
            ? { ...t, focus: t.focus.filter((_, i) => i !== idx) }
            : t
        ),
      })
    );
  };

  const addSearchTerm = (topicName: string) => {
    const val = (newTermDraft[topicName] || "").trim();
    if (!val) return;
    onChangeProfile(
      normalizeProfile({
        ...profile,
        topics: profile.topics.map((t) =>
          t.name === topicName
            ? {
                ...t,
                search_terms: Array.from(new Set([...(t.search_terms || []), val])),
              }
            : t
        ),
      })
    );
    setNewTermDraft((prev) => ({ ...prev, [topicName]: "" }));
  };

  const removeSearchTerm = (topicName: string, term: string) => {
    onChangeProfile(
      normalizeProfile({
        ...profile,
        topics: profile.topics.map((t) =>
          t.name === topicName
            ? {
                ...t,
                search_terms: (t.search_terms || []).filter((s) => s !== term),
              }
            : t
        ),
      })
    );
  };

  const addCustomTopic = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = customName.trim();
    if (!cleanName) return;
    if (profile.topics.some((t) => t.name.toLowerCase() === cleanName.toLowerCase())) {
      setCustomName("");
      return;
    }
    const parsedTerms = customTerms
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const addedWeight = 1 / (profile.topics.length + 1);
    const scaled = profile.topics.map((t) => ({
      ...t,
      weight: t.weight * (1 - addedWeight),
    }));
    onChangeProfile(
      normalizeProfile({
        ...profile,
        topics: [
          ...scaled,
          {
            name: cleanName,
            weight: addedWeight,
            focus:
              parsedTerms.length > 0
                ? [`Key reporting and market moves on ${parsedTerms.join(", ")}`]
                : [`High-signal developments, deals, and analysis in ${cleanName}`],
            search_terms: parsedTerms.length > 0 ? parsedTerms : [cleanName],
          },
        ],
      })
    );
    setCustomName("");
    setCustomTerms("");
    setExpandedTopic(cleanName);
  };

  const setUsShare = (usDecimal: number) => {
    const us = Math.min(1, Math.max(0, Number(usDecimal.toFixed(2))));
    onChangeProfile(
      normalizeProfile({
        ...profile,
        geography: { us, global: Number((1 - us).toFixed(2)) },
      })
    );
  };

  const addIgnoreRule = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = ignoreInput.trim();
    if (!clean) return;
    if (profile.ignore.some((i) => i.toLowerCase() === clean.toLowerCase())) {
      setIgnoreInput("");
      return;
    }
    onChangeProfile(
      normalizeProfile({
        ...profile,
        ignore: [...profile.ignore, clean],
      })
    );
    setIgnoreInput("");
  };

  const removeIgnoreRule = (item: string) => {
    onChangeProfile(
      normalizeProfile({
        ...profile,
        ignore: profile.ignore.filter((i) => i !== item),
      })
    );
  };

  const activeTopicNames = new Set(profile.topics.map((t) => t.name.toLowerCase()));

  return (
    <div className="space-y-6">
      {/* Section 1: Active Topic Weightings & Fine-Tuning */}
      <section className="rounded-2xl border border-[#E5E5E5] bg-white p-6 dark:border-[#262626] dark:bg-[#0E0E0E]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3]">
              Coverage Allocation
            </p>
            <h2 className="mt-0.5 font-serif text-2xl font-bold tracking-tight text-[#111111] dark:text-[#FAFAFA]">
              Topic Weights &amp; Focus Areas
            </h2>
            <p className="mt-1 text-xs text-[#525252] dark:text-[#A3A3A3]">
              Drag sliders to rebalance story slots across your email edition and More Stories feed. Lock any topic to keep its share fixed.
            </p>
          </div>
          {profile.topics.length > 1 && (
            <button
              type="button"
              onClick={resetEqualWeights}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#E5E5E5] px-3 text-xs font-medium text-[#525252] transition-colors hover:border-[#111111] hover:text-[#111111] dark:border-[#262626] dark:text-[#A3A3A3] dark:hover:border-white dark:hover:text-white"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Equalize</span>
            </button>
          )}
        </div>

        {/* Visual Proportional Allocation Bar */}
        <div className="mt-5">
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-[#EFEFEF] dark:bg-[#1E1E1E]">
            {profile.topics.map((topic, idx) => (
              <div
                key={topic.name}
                style={{ width: `${Math.max(4, Math.round(topic.weight * 100))}%` }}
                title={`${topic.name}: ${Math.round(topic.weight * 100)}%`}
                className={`h-full transition-all duration-200 ${
                  SEGMENT_SHADES[idx % SEGMENT_SHADES.length]
                } ${idx > 0 ? "border-l border-white dark:border-[#0E0E0E]" : ""}`}
              />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#525252] dark:text-[#A3A3A3]">
            {profile.topics.map((topic, idx) => (
              <span key={topic.name} className="inline-flex items-center gap-1.5">
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    SEGMENT_SHADES[idx % SEGMENT_SHADES.length]
                  }`}
                />
                <span>{topic.name}</span>
                <span className="font-mono tabular-nums">{Math.round(topic.weight * 100)}%</span>
              </span>
            ))}
          </div>
        </div>

        {/* Per-Topic Weight Sliders + Expandable Interest Editor */}
        <div className="mt-6 space-y-3">
          {profile.topics.map((topic) => {
            const pct = Math.round(topic.weight * 100);
            const isLocked = lockedTopics.has(topic.name);
            const isExpanded = expandedTopic === topic.name;
            const isCustom = !STANDARD_TOPIC_SET.has(topic.name.toLowerCase());
            const estSlots = Math.max(
              1,
              Math.round(topic.weight * profile.format.stories.max)
            );

            return (
              <div
                key={topic.name}
                className="rounded-xl border border-[#E5E5E5] bg-[#FAFAFA] p-4 transition-colors dark:border-[#242424] dark:bg-[#141414]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
                      {topic.name}
                    </span>
                    {isCustom && (
                      <span className="rounded-full border border-[#D4D4D4] px-2 py-0.5 text-[10px] font-medium text-[#525252] dark:border-[#404040] dark:text-[#A3A3A3]">
                        Custom
                      </span>
                    )}
                    <span className="text-[11px] text-[#737373] dark:text-[#A3A3A3]">
                      ~{estSlots} {estSlots === 1 ? "story" : "stories"}/edition
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="min-w-[44px] text-right font-mono text-sm font-bold text-[#111111] tabular-nums dark:text-[#FAFAFA]">
                      {pct}%
                    </span>

                    {profile.topics.length > 1 && (
                      <button
                        type="button"
                        onClick={() => toggleLock(topic.name)}
                        title={isLocked ? "Unlock weight" : "Lock weight"}
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                          isLocked
                            ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                            : "border-transparent text-[#737373] hover:border-[#D4D4D4] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:border-[#404040] dark:hover:text-white"
                        }`}
                      >
                        {isLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedTopic(isExpanded ? null : topic.name)
                      }
                      className="inline-flex h-7 items-center gap-1 rounded-full border border-[#E5E5E5] bg-white px-2.5 text-[11px] font-medium text-[#404040] transition-colors hover:border-[#111111] hover:text-[#111111] dark:border-[#2A2A2A] dark:bg-[#0E0E0E] dark:text-[#D4D4D4]"
                    >
                      <span>Interests</span>
                      <ChevronDown
                        className={`h-3 w-3 transition-transform ${
                          isExpanded ? "rotate-180" : ""
                        }`}
                      />
                    </button>

                    {profile.topics.length > 1 && (
                      <button
                        type="button"
                        onClick={() => toggleCatalogTopic(topic.name)}
                        title={`Remove ${topic.name}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#737373] transition-colors hover:bg-[#EFEFEF] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:bg-[#222222] dark:hover:text-white"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Tactile Slider */}
                {profile.topics.length > 1 && (
                  <div className="mt-3 flex items-center gap-3">
                    <input
                      type="range"
                      min={5}
                      max={85}
                      step={1}
                      value={pct}
                      disabled={isLocked}
                      onChange={(e) =>
                        updateTopicWeight(topic.name, Number(e.target.value))
                      }
                      aria-label={`${topic.name} weight percentage`}
                      className={`studio-slider w-full ${isLocked ? "opacity-45 cursor-not-allowed" : ""}`}
                    />
                  </div>
                )}

                {/* Expandable Topic Focus & Search Keywords Drawer */}
                {isExpanded && (
                  <div className="mt-4 space-y-4 border-t border-[#E5E5E5] pt-4 dark:border-[#262626]">
                    {/* Editorial Focus Points */}
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#737373] dark:text-[#A3A3A3]">
                        Editorial Focus Angles
                      </p>
                      <div className="mt-2 space-y-1.5">
                        {topic.focus.map((bullet, bIdx) => (
                          <div
                            key={`${topic.name}-focus-${bIdx}`}
                            className="flex items-start justify-between gap-2 rounded-lg border border-[#E5E5E5] bg-white px-3 py-2 text-xs text-[#262626] dark:border-[#262626] dark:bg-[#0E0E0E] dark:text-[#E5E5E5]"
                          >
                            <span>{bullet}</span>
                            {topic.focus.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeFocusBullet(topic.name, bIdx)}
                                className="shrink-0 text-[#737373] hover:text-[#111111] dark:hover:text-white"
                                aria-label="Remove focus point"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                      <div className="mt-2 flex gap-2">
                        <input
                          type="text"
                          value={newFocusDraft[topic.name] || ""}
                          onChange={(e) =>
                            setNewFocusDraft((prev) => ({
                              ...prev,
                              [topic.name]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addFocusBullet(topic.name);
                            }
                          }}
                          placeholder={`Add a focus angle for ${topic.name} (e.g. M&A, earnings, policy)...`}
                          className="h-9 flex-1 rounded-lg border border-[#D4D4D4] bg-white px-3 text-xs text-[#111111] placeholder:text-[#737373] focus:border-[#111111] focus:outline-none dark:border-[#333333] dark:bg-[#0A0A0A] dark:text-[#FAFAFA]"
                        />
                        <button
                          type="button"
                          onClick={() => addFocusBullet(topic.name)}
                          className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#111111] px-3 text-xs font-medium text-[#111111] hover:bg-[#111111] hover:text-white dark:border-white dark:text-white dark:hover:bg-white dark:hover:text-[#0A0A0A]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Add</span>
                        </button>
                      </div>
                    </div>

                    {/* Priority Search Keywords */}
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#737373] dark:text-[#A3A3A3]">
                        Priority Keywords &amp; Entities
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(topic.search_terms || []).map((term) => (
                          <span
                            key={term}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[#D4D4D4] bg-white px-2.5 py-1 text-xs font-medium text-[#111111] dark:border-[#383838] dark:bg-[#0E0E0E] dark:text-[#FAFAFA]"
                          >
                            <span>{term}</span>
                            <button
                              type="button"
                              onClick={() => removeSearchTerm(topic.name, term)}
                              aria-label={`Remove keyword ${term}`}
                              className="text-[#737373] hover:text-[#111111] dark:hover:text-white"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                        {(topic.search_terms || []).length === 0 && (
                          <span className="text-xs text-[#737373] dark:text-[#A3A3A3]">
                            No custom keywords yet—add companies, tickers, or sub-themes to boost matching stories.
                          </span>
                        )}
                      </div>
                      <div className="mt-2 flex gap-2">
                        <input
                          type="text"
                          value={newTermDraft[topic.name] || ""}
                          onChange={(e) =>
                            setNewTermDraft((prev) => ({
                              ...prev,
                              [topic.name]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addSearchTerm(topic.name);
                            }
                          }}
                          placeholder="e.g. Nvidia, Permian, GLP-1, Fed..."
                          className="h-9 flex-1 rounded-lg border border-[#D4D4D4] bg-white px-3 text-xs text-[#111111] placeholder:text-[#737373] focus:border-[#111111] focus:outline-none dark:border-[#333333] dark:bg-[#0A0A0A] dark:text-[#FAFAFA]"
                        />
                        <button
                          type="button"
                          onClick={() => addSearchTerm(topic.name)}
                          className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#E5E5E5] bg-white px-3 text-xs font-medium text-[#111111] hover:border-[#111111] dark:border-[#2E2E2E] dark:bg-[#0E0E0E] dark:text-[#FAFAFA]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Keyword</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 2: Add or Remove Catalog Beats */}
      <section className="rounded-2xl border border-[#E5E5E5] bg-white p-6 dark:border-[#262626] dark:bg-[#0E0E0E]">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3]">
          Editorial Catalog
        </p>
        <h3 className="mt-0.5 font-serif text-xl font-bold text-[#111111] dark:text-[#FAFAFA]">
          Add or Remove Topic Beats
        </h3>
        <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {TOPIC_CATALOG.map((cat) => {
            const active = activeTopicNames.has(cat.name.toLowerCase());
            return (
              <button
                key={cat.name}
                type="button"
                onClick={() => toggleCatalogTopic(cat.name)}
                className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition-all active:scale-[0.98] ${
                  active
                    ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                    : "border-[#E5E5E5] bg-white text-[#111111] hover:border-[#A3A3A3] dark:border-[#262626] dark:bg-[#111111] dark:text-[#FAFAFA] dark:hover:border-[#525252]"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{cat.name}</span>
                  {active ? (
                    <Check className="h-4 w-4 shrink-0" />
                  ) : (
                    <Plus className="h-4 w-4 shrink-0 opacity-50" />
                  )}
                </div>
                <p
                  className={`mt-1 line-clamp-2 text-[11px] leading-snug ${
                    active
                      ? "text-white/75 dark:text-[#0A0A0A]/75"
                      : "text-[#737373] dark:text-[#A3A3A3]"
                  }`}
                >
                  {cat.tagline}
                </p>
              </button>
            );
          })}
        </div>

        {/* Custom Beat Creator */}
        <div className="mt-6 border-t border-[#EFEFEF] pt-5 dark:border-[#222222]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
                Add a Custom Niche Beat
              </h4>
              <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
                Track any specialized market, region, or industry alongside standard beats.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAiDesk((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E5E5] px-3 py-1 text-xs font-medium text-[#404040] transition-colors hover:border-[#111111] hover:text-[#111111] dark:border-[#262626] dark:text-[#D4D4D4]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{showAiDesk ? "Hide AI Desk" : "Use AI Topic Desk"}</span>
            </button>
          </div>

          <form onSubmit={addCustomTopic} className="mt-3 grid gap-2.5 sm:grid-cols-12">
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Beat name (e.g. Maritime Shipping)"
              className="h-10 rounded-lg border border-[#D4D4D4] bg-neutral-100/75 px-3 text-sm text-[#111111] placeholder:text-[#737373] focus:border-[#111111] focus:outline-none dark:border-[#333333] dark:bg-neutral-900/75 dark:text-[#FAFAFA] sm:col-span-5"
            />
            <input
              type="text"
              value={customTerms}
              onChange={(e) => setCustomTerms(e.target.value)}
              placeholder="Keywords, comma-separated (optional)"
              className="h-10 rounded-lg border border-[#D4D4D4] bg-neutral-100/75 px-3 text-sm text-[#111111] placeholder:text-[#737373] focus:border-[#111111] focus:outline-none dark:border-[#333333] dark:bg-neutral-900/75 dark:text-[#FAFAFA] sm:col-span-5"
            />
            <button
              type="submit"
              disabled={!customName.trim()}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[#111111] bg-[#111111] px-4 text-xs font-semibold text-white transition-all hover:opacity-90 disabled:opacity-35 dark:border-white dark:bg-white dark:text-[#0A0A0A] sm:col-span-2"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Beat</span>
            </button>
          </form>

          {showAiDesk && (
            <div className="mt-4 rounded-xl border border-[#E5E5E5] bg-[#FAFAFA] p-4 dark:border-[#262626] dark:bg-[#141414]">
              <CustomTopicDesk
                profile={profile}
                onUpdateProfile={(next) => onChangeProfile(normalizeProfile(next))}
              />
            </div>
          )}
        </div>
      </section>

      {/* Section 3: Geography Balance & Noise Filter */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#E5E5E5] bg-white p-6 dark:border-[#262626] dark:bg-[#0E0E0E]">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3]">
            <Globe className="h-3.5 w-3.5" />
            <span>Regional Balance</span>
          </div>
          <h3 className="mt-0.5 font-serif text-xl font-bold text-[#111111] dark:text-[#FAFAFA]">
            Domestic vs. Global Coverage
          </h3>

          <div className="mt-4 flex items-center justify-between text-xs font-semibold tabular-nums">
            <span>{Math.round(profile.geography.us * 100)}% Domestic (US)</span>
            <span>{Math.round(profile.geography.global * 100)}% Global</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(profile.geography.us * 100)}
            onChange={(e) => setUsShare(Number(e.target.value) / 100)}
            aria-label="Domestic US percentage"
            className="studio-slider mt-3 w-full"
          />

          <div className="mt-4 flex flex-wrap gap-1.5">
            {GEO_PRESETS.map((p) => {
              const active = Math.abs(profile.geography.us - p.us) < 0.03;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setUsShare(p.us)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                      : "border-[#E5E5E5] text-[#525252] hover:border-[#A3A3A3] dark:border-[#262626] dark:text-[#A3A3A3]"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </section>

        <section className="rounded-2xl border border-[#E5E5E5] bg-white p-6 dark:border-[#262626] dark:bg-[#0E0E0E]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3]">
            Editorial Guardrails
          </p>
          <h3 className="mt-0.5 font-serif text-xl font-bold text-[#111111] dark:text-[#FAFAFA]">
            Mute &amp; Ignore Filters
          </h3>
          <p className="mt-1 text-xs text-[#737373] dark:text-[#A3A3A3]">
            Topics or story styles automatically suppressed from your email and discovery feed.
          </p>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {profile.ignore.map((rule) => (
              <span
                key={rule}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E5E5] bg-[#FAFAFA] px-3 py-1 text-xs text-[#404040] dark:border-[#262626] dark:bg-[#141414] dark:text-[#D4D4D4]"
              >
                <span>{rule}</span>
                <button
                  type="button"
                  onClick={() => removeIgnoreRule(rule)}
                  aria-label={`Remove ignore rule ${rule}`}
                  className="text-[#737373] hover:text-[#111111] dark:hover:text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>

          <form onSubmit={addIgnoreRule} className="mt-3 flex gap-2">
            <input
              type="text"
              value={ignoreInput}
              onChange={(e) => setIgnoreInput(e.target.value)}
              placeholder="Add phrase to filter out (e.g. meme coins)..."
              className="h-9 flex-1 rounded-lg border border-[#D4D4D4] bg-neutral-100/75 px-3 text-xs text-[#111111] placeholder:text-[#737373] focus:border-[#111111] focus:outline-none dark:border-[#333333] dark:bg-neutral-900/75 dark:text-[#FAFAFA]"
            />
            <button
              type="submit"
              disabled={!ignoreInput.trim()}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#E5E5E5] px-3 text-xs font-medium text-[#111111] hover:border-[#111111] disabled:opacity-35 dark:border-[#2E2E2E] dark:text-[#FAFAFA]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Mute</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
