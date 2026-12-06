"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ChevronDown, Plus, X } from "lucide-react";
import { TOPIC_CATALOG, normalizeProfile } from "@/lib/catalog";
import type { NewsletterProfile } from "@/lib/types";
import { CustomTopicDesk } from "@/components/CustomTopicDesk";

interface TopicWeightsPanelProps {
  profile: NewsletterProfile;
  onChangeProfile: (next: NewsletterProfile) => void;
}

const SEGMENT_SHADES = [
  "bg-[#171717] dark:bg-[#FAFAFA]",
  "bg-[#525252] dark:bg-[#B5B5B5]",
  "bg-[#8A8A8A] dark:bg-[#7A7A7A]",
  "bg-[#B8B8B8] dark:bg-[#525252]",
  "bg-[#D4D4D4] dark:bg-[#383838]",
];

const GEO_PRESETS = [
  { label: "90% US", us: 0.9 },
  { label: "70% US", us: 0.7 },
  { label: "50 / 50", us: 0.5 },
  { label: "30% US", us: 0.3 },
];

export function TopicWeightsPanel({
  profile,
  onChangeProfile,
}: TopicWeightsPanelProps) {
  const [sliderValues, setSliderValues] = useState<Record<string, number>>({});
  const [isDraggingSlider, setIsDraggingSlider] = useState(false);
  const [expandedTopic, setExpandedTopic] = useState<string | null>(null);
  const [newFocusDraft, setNewFocusDraft] = useState<Record<string, string>>({});
  const [newTermDraft, setNewTermDraft] = useState<Record<string, string>>({});
  const [ignoreInput, setIgnoreInput] = useState("");
  const [showCustomDesk, setShowCustomDesk] = useState(false);

  const getSliderValue = (topicName: string, fallbackWeight: number) =>
    sliderValues[topicName] ?? Math.round(fallbackWeight * 100);

  const commitSliderWeights = useCallback(
    (nextSliders: Record<string, number>) => {
      const total = profile.topics.reduce(
        (acc, t) => acc + Math.max(0, nextSliders[t.name] ?? Math.round(t.weight * 100)),
        0
      );
      onChangeProfile(
        normalizeProfile({
          ...profile,
          topics: profile.topics.map((t) => {
            const raw = nextSliders[t.name] ?? Math.round(t.weight * 100);
            return {
              ...t,
              weight: total > 0 ? Math.max(0.01, raw / total) : 1 / profile.topics.length,
            };
          }),
        })
      );
    },
    [profile, onChangeProfile]
  );

  useEffect(() => {
    if (Object.keys(sliderValues).length === 0) return;
    if (isDraggingSlider) return;
    commitSliderWeights(sliderValues);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sliderValues, isDraggingSlider]);

  const topicNamesKey = profile.topics.map((t) => t.name).join("|");
  useEffect(() => {
    setSliderValues({});
  }, [topicNamesKey]);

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

  const resetEqualWeights = () => {
    const equalPct = Math.round(100 / Math.max(1, profile.topics.length));
    const nextSliders: Record<string, number> = {};
    for (const t of profile.topics) nextSliders[t.name] = equalPct;
    setIsDraggingSlider(false);
    setSliderValues(nextSliders);
    const equal = 1 / profile.topics.length;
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
    setSliderValues({});
    if (exists) {
      if (profile.topics.length <= 1) return;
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
          { name: topicName, weight: addedWeight, focus: cat?.defaultFocus || [] },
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
      normalizeProfile({ ...profile, ignore: [...profile.ignore, clean] })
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

  const weightsAreUnequal =
    profile.topics.length > 1 &&
    profile.topics.some(
      (t) => Math.abs(t.weight - 1 / profile.topics.length) > 0.03
    );

  // Borderless tonal chips — zero decorative box outlines
  const chipClass = (active: boolean) =>
    `inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition-all duration-150 active:scale-[0.96] ${
      active
        ? "bg-[#111111] text-white dark:bg-white dark:text-[#0A0A0A]"
        : "bg-[#F4F4F4] text-[#404040] hover:bg-[#EAEAEA] hover:text-[#111111] dark:bg-[#171717] dark:text-[#C7C7C7] dark:hover:bg-[#222222] dark:hover:text-white"
    }`;

  // Borderless flat surface input
  const inputClass =
    "h-10 flex-1 rounded-full border-0 bg-[#F4F4F4] px-4 text-sm text-[#111111] placeholder:text-[#8A8A8A] transition-colors focus:bg-[#EDEDED] focus:outline-none dark:bg-[#171717] dark:text-[#FAFAFA] dark:placeholder:text-[#737373] dark:focus:bg-[#1F1F1F]";

  const iconBtnClass =
    "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F4F4F4] text-[#525252] transition-colors hover:bg-[#E5E5E5] hover:text-[#111111] disabled:opacity-30 dark:bg-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#242424] dark:hover:text-white";

  return (
    <div className="space-y-12">
      <h1 className="font-serif text-3xl font-bold tracking-tight text-[#111111] dark:text-[#FAFAFA]">
        Topics &amp; weights
      </h1>

      {/* 1. Beats Picker — borderless tonal chips */}
      <section className="space-y-3.5">
        <span className="block font-mono text-[11px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
          Beats
        </span>
        <div className="flex flex-wrap gap-2">
          {TOPIC_CATALOG.map((cat) => {
            const selected = profile.topics.some(
              (t) => t.name.toLowerCase() === cat.name.toLowerCase()
            );
            return (
              <button
                key={cat.name}
                type="button"
                onClick={() => toggleCatalogTopic(cat.name)}
                aria-pressed={selected}
                className={chipClass(selected)}
              >
                <span>{cat.name}</span>
                {selected && <Check className="animate-check-pop h-3.5 w-3.5" />}
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Zero-Lag Independent Sliders + 1:1 flex-grow Bar */}
      <section className="space-y-5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
            Weights
          </span>
          {weightsAreUnequal && (
            <button
              type="button"
              onClick={resetEqualWeights}
              className="text-xs text-[#8A8A8A] transition-colors hover:text-[#111111] dark:text-[#737373] dark:hover:text-white"
            >
              Reset equal
            </button>
          )}
        </div>

        {profile.topics.length > 1 && (
          <div className="flex h-2 w-full gap-1 overflow-hidden rounded-full">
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

        <div className="space-y-6 pt-1">
          {profile.topics.map((topic, idx) => {
            const sliderPct = getSliderValue(topic.name, topic.weight);
            const isExpanded = expandedTopic === topic.name;

            return (
              <div key={topic.name} className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2.5">
                    {profile.topics.length > 1 && (
                      <span
                        className={`h-2 w-2 rounded-full ${
                          SEGMENT_SHADES[idx % SEGMENT_SHADES.length]
                        }`}
                      />
                    )}
                    <span className="font-medium text-[#111111] dark:text-[#FAFAFA]">
                      {topic.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setExpandedTopic(isExpanded ? null : topic.name)}
                      className="inline-flex items-center gap-0.5 text-xs text-[#8A8A8A] transition-colors hover:text-[#111111] dark:text-[#737373] dark:hover:text-white"
                    >
                      <span>Focus</span>
                      <ChevronDown
                        className={`h-3 w-3 transition-transform ${
                          isExpanded ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                  </div>

                  <span className="font-mono text-xs text-[#525252] tabular-nums dark:text-[#A3A3A3]">
                    {sliderPct}%
                  </span>
                </div>

                {profile.topics.length > 1 && (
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
                )}

                {/* Pure indented Focus & Keywords — zero border boxes or stripes */}
                {isExpanded && (
                  <div className="animate-step-forward space-y-5 pl-4 pt-2">
                    <div className="space-y-2.5">
                      <span className="block font-mono text-[10px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
                        Focus angles
                      </span>
                      <ul className="space-y-2 text-xs leading-relaxed text-[#404040] dark:text-[#CCCCCC]">
                        {topic.focus.map((bullet, bIdx) => (
                          <li
                            key={`${topic.name}-f-${bIdx}`}
                            className="flex items-start justify-between gap-3"
                          >
                            <span>{bullet}</span>
                            {topic.focus.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeFocusBullet(topic.name, bIdx)}
                                aria-label="Remove angle"
                                className="shrink-0 text-[#A3A3A3] hover:text-[#111111] dark:hover:text-white"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                      <div className="flex gap-2">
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
                          placeholder="Add focus angle..."
                          className={inputClass}
                        />
                        <button
                          type="button"
                          onClick={() => addFocusBullet(topic.name)}
                          className={iconBtnClass}
                          aria-label="Add focus angle"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      <span className="block font-mono text-[10px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
                        Priority keywords
                      </span>
                      {(topic.search_terms || []).length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {(topic.search_terms || []).map((term) => (
                            <span
                              key={term}
                              className="inline-flex items-center gap-1.5 rounded-full bg-[#F4F4F4] px-3 py-1 text-xs text-[#404040] dark:bg-[#171717] dark:text-[#CCCCCC]"
                            >
                              <span>{term}</span>
                              <button
                                type="button"
                                onClick={() => removeSearchTerm(topic.name, term)}
                                aria-label={`Remove ${term}`}
                                className="opacity-60 hover:opacity-100"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="flex gap-2">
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
                          placeholder="Add company, ticker, or keyword..."
                          className={inputClass}
                        />
                        <button
                          type="button"
                          onClick={() => addSearchTerm(topic.name)}
                          className={iconBtnClass}
                          aria-label="Add keyword"
                        >
                          <Plus className="h-4 w-4" />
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

      {/* 3. Custom Beat */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
            Custom beat
          </span>
          <button
            type="button"
            onClick={() => setShowCustomDesk((v) => !v)}
            className="text-xs text-[#737373] transition-colors hover:text-[#111111] dark:text-[#8E8E8E] dark:hover:text-white"
          >
            {showCustomDesk ? "Hide" : "Add custom topic →"}
          </button>
        </div>
        {showCustomDesk && (
          <div className="animate-step-forward pt-1">
            <CustomTopicDesk
              profile={profile}
              onUpdateProfile={(next) => onChangeProfile(normalizeProfile(next))}
            />
          </div>
        )}
      </section>

      {/* 4. Region */}
      <section className="space-y-3.5">
        <span className="block font-mono text-[11px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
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
                className={chipClass(active)}
              >
                {g.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* 5. Muted / Ignored */}
      <section className="space-y-3.5">
        <span className="block font-mono text-[11px] uppercase tracking-wider text-[#8A8A8A] dark:text-[#737373]">
          Muted topics
        </span>
        {profile.ignore.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {profile.ignore.map((rule) => (
              <span
                key={rule}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#F4F4F4] px-3 py-1 text-xs text-[#525252] dark:bg-[#171717] dark:text-[#A3A3A3]"
              >
                <span>{rule}</span>
                <button
                  type="button"
                  onClick={() => removeIgnoreRule(rule)}
                  aria-label={`Remove ${rule}`}
                  className="opacity-60 hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <form onSubmit={addIgnoreRule} className="flex gap-2">
          <input
            type="text"
            value={ignoreInput}
            onChange={(e) => setIgnoreInput(e.target.value)}
            placeholder="Mute a topic or phrase..."
            className={inputClass}
          />
          <button
            type="submit"
            disabled={!ignoreInput.trim()}
            aria-label="Add muted topic"
            className={iconBtnClass}
          >
            <Plus className="h-4 w-4" />
          </button>
        </form>
      </section>
    </div>
  );
}
