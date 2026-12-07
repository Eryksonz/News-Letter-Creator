import type { NewsletterProfile, SectionKey } from "./types";
import { resolveSportsTeam } from "./sportsCatalog";

export interface CatalogTopic {
  name: string;
  tagline: string;
  defaultFocus: string[];
}

export interface CatalogAsset {
  id: string;
  name: string;
  ticker: string;
  group: "index" | "commodity";
  region?: "us" | "global";
  samplePrice: string;
  samplePct: string;
  sampleAbs: string;
  positive: boolean;
}

export const TOPIC_CATALOG: CatalogTopic[] = [
  {
    name: "Markets",
    tagline: "US & global equity indexes, Fed, rates, bonds, earnings & macro",
    defaultFocus: [
      "What moved US and global markets today and why (indexes, rates, Fed, earnings, macro data)",
      "Major central bank policy shifts, inflation prints, and bond yield moves",
    ],
  },
  {
    name: "Energy",
    tagline: "Oil & gas, power, utilities, midstream, renewables & energy geopolitics",
    defaultFocus: [
      "M&A and signed transactions across oil & gas, power, midstream, and utilities",
      "WTI, Brent, and Henry Hub price moves and their drivers",
      "Energy geopolitics, OPEC+, sanctions, supply, and infrastructure",
    ],
  },
  {
    name: "Tech/AI",
    tagline: "AI labs, chips, data centers, Big Tech, cloud, startups & M&A",
    defaultFocus: [
      "Signed deals, acquisitions, and major funding rounds",
      "Moves by Nvidia, Microsoft, Alphabet, Meta, Amazon, OpenAI, Anthropic, and Apple",
      "AI infrastructure: semiconductors, data centers, compute, and power demand",
    ],
  },
  {
    name: "Healthcare",
    tagline: "Biotech, pharma, FDA approvals, clinical trials, medtech & healthcare M&A",
    defaultFocus: [
      "FDA approvals, clinical trial readouts, and major drug launches (GLP-1s, oncology, biotech)",
      "Pharma & healthcare M&A, licensing deals, and hospital/insurer earnings",
      "Healthcare policy, pricing, and regulatory shifts",
    ],
  },
  {
    name: "Defense",
    tagline: "Defense primes, aerospace, Pentagon budgets, defense tech & national security",
    defaultFocus: [
      "Major defense contracts, Pentagon budgets, and NATO/allied procurement",
      "Defense primes (Lockheed, RTX, Northrop, GD) and defense-tech leaders (Anduril, Palantir)",
      "Aerospace supply chains, drones, space defense, and export controls",
    ],
  },
  {
    name: "Consumer",
    tagline: "Retail, e-commerce, CPG, restaurants, luxury & consumer spending",
    defaultFocus: [
      "Major retail & consumer earnings, same-store sales, and pricing power",
      "Consumer spending trends, retail M&A, and tariff or supply-chain impacts",
    ],
  },
  {
    name: "Financial Services/Fintech",
    tagline: "Wall Street banks, private equity/credit, payments, fintech & regulation",
    defaultFocus: [
      "Investment banks, private credit, PE buyouts, IPOs, and capital markets activity",
      "Payments, fintech infrastructure, and banking regulation",
    ],
  },
  {
    name: "Real Estate",
    tagline: "Commercial & residential housing, REITs, mortgage rates & property deals",
    defaultFocus: [
      "Mortgage rates, home sales, housing starts, and residential price trends",
      "Commercial real estate, REITs, data-center real estate, and refinancing stress",
    ],
  },
  {
    name: "Industrials",
    tagline: "Manufacturing, autos/EVs, aviation, freight, logistics & supply chains",
    defaultFocus: [
      "Manufacturing orders, reshoring, tariffs, and global freight/shipping disruptions",
      "Autos, EVs, aviation (Boeing/Airbus), rail, and industrial automation",
    ],
  },
  {
    name: "Geopolitics",
    tagline: "Tariffs, sanctions, trade policy, central banks & global security",
    defaultFocus: [
      "Tariffs, export controls, sanctions, and trade agreements moving global markets",
      "Major geopolitical flashpoints, elections, and sovereign policy shifts",
    ],
  },
  {
    name: "Crypto",
    tagline: "Bitcoin, Ethereum, spot ETFs, stablecoins, institutional adoption & regulation",
    defaultFocus: [
      "Bitcoin/Ethereum flows, spot ETF activity, and institutional adoption",
      "Stablecoins, tokenization, and global crypto regulation",
    ],
  },
  {
    name: "Climate/Renewables",
    tagline: "Solar, wind, nuclear/SMRs, battery storage, grid & energy transition",
    defaultFocus: [
      "Utility-scale renewables, nuclear/SMRs, battery storage, and grid modernization",
      "Climate policy, tax credits, and clean-tech infrastructure financing",
    ],
  },
];

export const MISC_CATALOG = [
  { name: "Music", tagline: "Album drops, tours, streaming business & awards" },
  { name: "Movies & TV", tagline: "Box office, major film/series releases & studio deals" },
  { name: "Gaming", tagline: "Major releases, consoles, studio M&A & esports" },
  { name: "Science & Space", tagline: "SpaceX/NASA launches, physics & frontier research" },
];

export const MARKET_ASSETS: CatalogAsset[] = [
  { id: "sp500", name: "S&P 500", ticker: "^GSPC", group: "index", region: "us", samplePrice: "5,984.20", samplePct: "+0.62%", sampleAbs: "+36.85", positive: true },
  { id: "dow", name: "Dow Jones", ticker: "^DJI", group: "index", region: "us", samplePrice: "44,210.50", samplePct: "+0.41%", sampleAbs: "+180.40", positive: true },
  { id: "nasdaq", name: "Nasdaq Composite", ticker: "^IXIC", group: "index", region: "us", samplePrice: "19,142.75", samplePct: "+0.94%", sampleAbs: "+178.30", positive: true },
  { id: "russell2000", name: "Russell 2000", ticker: "^RUT", group: "index", region: "us", samplePrice: "2,348.10", samplePct: "-0.28%", sampleAbs: "-6.59", positive: false },
  { id: "ftse100", name: "FTSE 100", ticker: "^FTSE", group: "index", region: "global", samplePrice: "8,312.40", samplePct: "+0.35%", sampleAbs: "+28.99", positive: true },
  { id: "eurostoxx", name: "Euro Stoxx 50", ticker: "^STOXX50E", group: "index", region: "global", samplePrice: "4,918.60", samplePct: "-0.19%", sampleAbs: "-9.36", positive: false },
  { id: "nikkei", name: "Nikkei 225", ticker: "^N225", group: "index", region: "global", samplePrice: "39,420.00", samplePct: "+1.12%", sampleAbs: "+436.60", positive: true },
  { id: "us10y", name: "US 10Y Yield", ticker: "^TNX", group: "index", region: "us", samplePrice: "4.28%", samplePct: "-0.70%", sampleAbs: "-0.03%", positive: false },
  { id: "dxy", name: "US Dollar Index", ticker: "DX-Y.NYB", group: "index", region: "global", samplePrice: "105.62", samplePct: "-0.24%", sampleAbs: "-0.25", positive: false },
  { id: "wti", name: "WTI Crude", ticker: "CL=F", group: "commodity", samplePrice: "$69.84", samplePct: "+1.45%", sampleAbs: "+$1.00", positive: true },
  { id: "brent", name: "Brent Crude", ticker: "BZ=F", group: "commodity", samplePrice: "$73.52", samplePct: "+1.32%", sampleAbs: "+$0.96", positive: true },
  { id: "natgas", name: "Henry Hub Natural Gas", ticker: "NG=F", group: "commodity", samplePrice: "$3.184", samplePct: "-2.10%", sampleAbs: "-$0.068", positive: false },
  { id: "gold", name: "Gold", ticker: "GC=F", group: "commodity", samplePrice: "$2,654.30", samplePct: "+0.78%", sampleAbs: "+$20.55", positive: true },
  { id: "silver", name: "Silver", ticker: "SI=F", group: "commodity", samplePrice: "$31.22", samplePct: "+1.14%", sampleAbs: "+$0.35", positive: true },
  { id: "copper", name: "Copper", ticker: "HG=F", group: "commodity", samplePrice: "$4.195", samplePct: "+0.86%", sampleAbs: "+$0.036", positive: true },
  { id: "btc", name: "Bitcoin", ticker: "BTC-USD", group: "commodity", samplePrice: "$94,820.00", samplePct: "+2.40%", sampleAbs: "+$2,222.00", positive: true },
  { id: "eth", name: "Ethereum", ticker: "ETH-USD", group: "commodity", samplePrice: "$3,412.50", samplePct: "+1.85%", sampleAbs: "+$62.00", positive: true },
];

export const DEFAULT_SECTIONS: SectionKey[] = [
  "market_snapshot",
  "price_changes",
  "economic_events",
  "stories",
  "stock_of_the_day",
  "sports",
  "misc",
];

export function createDefaultProfile(): NewsletterProfile {
  return {
    newsletter_title: "Daily Briefing",
    user: {
      name: "",
      email: "",
      timezone: "America/Chicago",
    },
    topics: [
      {
        name: "Markets",
        weight: 0.5,
        focus: TOPIC_CATALOG[0].defaultFocus,
      },
      {
        name: "Tech/AI",
        weight: 0.5,
        focus: TOPIC_CATALOG[2].defaultFocus,
      },
    ],
    geography: { us: 0.7, global: 0.3 },
    markets: {
      indexes: ["sp500", "dow", "nasdaq"],
      commodities: ["wti", "gold"],
    },
    ignore: [
      "pop culture gossip and celebrity drama",
      "unsourced rumors or pure speculation with no factual basis",
      "routine gadget reviews",
    ],
    allow_exceptions: [
      "Data-grounded analysis and think pieces within selected topics",
    ],
    format: {
      target_read_minutes: 5,
      sections: [...DEFAULT_SECTIONS],
      stories: {
        max: 5,
        per_story:
          "2-3 sentence neutral summary with drivers, then a 4-5 sentence analysis covering why it happened, significance, and knock-on effects",
      },
      tone: "neutral summary, then clearly labeled analysis",
    },
    economic_events: {
      title: "Economic Events",
      max: 4,
      min_score: 7,
      priority: [
        "United States (primary): Fed meetings/decisions/minutes, CPI/PCE inflation, jobs, GDP, retail sales, ISM/PMI",
        "European Union / ECB & major global central banks: rate decisions, inflation, tariffs, export controls, sanctions",
      ],
      exclude: [
        "minor regional surveys or second-tier indicators",
        "routine commentary with no actual data release or policy action",
      ],
    },
    stock_of_the_day: {
      title: "Stock of the Day",
      min_score: 7,
      sector_preference: ["Tech/AI"],
      other_movers_max: 3,
    },
    price_change: {
      window: "prior regular-session close (4:00 PM ET) to current regular-session open (9:30 AM ET)",
      sparkline: true,
      cause_note: {
        small_move_threshold_pct: 0.3,
      },
    },
    sports: {
      teams: [],
      include_game_recaps: true,
      include_team_sales: false,
      min_score: 8,
    },
    misc_topics: [],
    delivery: {
      time_et: "08:00",
      time_local: "08:00",
      weekdays_only: true,
    },
  };
}

export function normalizeProfile(input: Partial<NewsletterProfile>): NewsletterProfile {
  const base = createDefaultProfile();
  const merged: NewsletterProfile = {
    ...base,
    ...input,
    user: { ...base.user, ...(input.user || {}) },
    geography: { ...base.geography, ...(input.geography || {}) },
    markets: {
      indexes: Array.isArray(input.markets?.indexes)
        ? input.markets.indexes
        : base.markets.indexes,
      commodities: Array.isArray(input.markets?.commodities)
        ? input.markets.commodities
        : base.markets.commodities,
    },
    format: {
      ...base.format,
      ...(input.format || {}),
      stories: {
        ...base.format.stories,
        ...(input.format?.stories || {}),
      },
      sections:
        Array.isArray(input.format?.sections) && input.format.sections.length > 0
          ? (input.format.sections as SectionKey[])
          : base.format.sections,
    },
    economic_events: { ...base.economic_events, ...(input.economic_events || {}) },
    stock_of_the_day: { ...base.stock_of_the_day, ...(input.stock_of_the_day || {}) },
    price_change: {
      ...base.price_change,
      ...(input.price_change || {}),
      cause_note: {
        ...base.price_change.cause_note,
        ...(input.price_change?.cause_note || {}),
      },
    },
    sports: { ...base.sports, ...(input.sports || {}) },
    misc_topics: Array.isArray(input.misc_topics) ? input.misc_topics : base.misc_topics,
    delivery: { ...base.delivery, ...(input.delivery || {}) },
    ignore: Array.isArray(input.ignore) ? input.ignore : base.ignore,
    allow_exceptions: Array.isArray(input.allow_exceptions)
      ? input.allow_exceptions
      : base.allow_exceptions,
    topics:
      Array.isArray(input.topics) && input.topics.length > 0
        ? input.topics
        : base.topics,
  };

  // Normalize topic weights so they always sum cleanly to 1.0
  const cleanedTopics = merged.topics
    .filter((t) => t && t.name && t.name.trim())
    .map((t) => {
      const cat = TOPIC_CATALOG.find(
        (c) => c.name.toLowerCase() === t.name.trim().toLowerCase()
      );
      return {
        name: cat ? cat.name : t.name.trim(),
        weight: Math.max(0.05, Number(t.weight) || 0.2),
        focus:
          Array.isArray(t.focus) && t.focus.length > 0
            ? t.focus.filter(Boolean)
            : cat
            ? cat.defaultFocus
            : [`Key news, deals, and market-moving developments in ${t.name.trim()}`],
        ...(Array.isArray(t.search_terms) && t.search_terms.length > 0
          ? { search_terms: Array.from(new Set(t.search_terms.map((s) => s.trim()).filter(Boolean))) }
          : {}),
      };
    });

  const weightSum = cleanedTopics.reduce((acc, t) => acc + t.weight, 0);
  merged.topics = cleanedTopics.map((t) => ({
    ...t,
    weight: Number((t.weight / (weightSum || 1)).toFixed(3)),
  }));

  // Normalize geography split to sum to 1.0
  const rawUs = Math.max(0, Number(merged.geography.us ?? 0.7));
  const rawGlobal = Math.max(0, Number(merged.geography.global ?? 0.3));
  const geoSum = rawUs + rawGlobal;
  if (geoSum > 0) {
    const usNorm = Number((rawUs / geoSum).toFixed(2));
    merged.geography = { us: usNorm, global: Number((1 - usNorm).toFixed(2)) };
  } else {
    merged.geography = { us: 0.7, global: 0.3 };
  }

  // Deduplicate asset IDs & validate against catalog
  const validAssetIds = new Set(MARKET_ASSETS.map((a) => a.id));
  const resolveAssetId = (val: string): string | null => {
    const v = val.trim().toLowerCase();
    if (validAssetIds.has(v)) return v;
    const byNameOrTicker = MARKET_ASSETS.find(
      (a) =>
        a.name.toLowerCase() === v ||
        a.ticker.toLowerCase() === v ||
        a.name.toLowerCase().includes(v)
    );
    return byNameOrTicker ? byNameOrTicker.id : null;
  };

  merged.markets.indexes = Array.from(
    new Set(
      merged.markets.indexes
        .map(resolveAssetId)
        .filter((id): id is string => {
          if (!id) return false;
          const a = MARKET_ASSETS.find((x) => x.id === id);
          return a?.group === "index";
        })
    )
  );
  merged.markets.commodities = Array.from(
    new Set(
      merged.markets.commodities
        .map(resolveAssetId)
        .filter((id): id is string => {
          if (!id) return false;
          const a = MARKET_ASSETS.find((x) => x.id === id);
          return a?.group === "commodity";
        })
    )
  );

  // Clean & strictly validate sports teams against the verified sports directory
  merged.sports.teams = Array.from(
    new Set(
      (merged.sports.teams || [])
        .map((t) => resolveSportsTeam(String(t || ""))?.name || "")
        .filter(Boolean)
    )
  );
  merged.misc_topics = (merged.misc_topics || [])
    .filter((m) => m && m.name && m.name.trim())
    .map((m) => ({
      name: m.name.trim(),
      focus: Array.isArray(m.focus) ? m.focus.filter(Boolean) : [],
      ...(Array.isArray(m.search_terms) && m.search_terms.length > 0
        ? { search_terms: Array.from(new Set(m.search_terms.map((s) => s.trim()).filter(Boolean))) }
        : {}),
    }));

  // Update Stock of the Day sector preference from top non-Markets topics if not explicitly custom
  if (!merged.stock_of_the_day.sector_preference?.length) {
    const nonMarket = merged.topics
      .filter((t) => t.name !== "Markets")
      .slice(0, 2)
      .map((t) => t.name);
    merged.stock_of_the_day.sector_preference = nonMarket.length
      ? nonMarket
      : ["Markets"];
  }

  // Clamp read minutes & max stories
  merged.format.target_read_minutes = Math.min(
    12,
    Math.max(2, Math.round(Number(merged.format.target_read_minutes) || 5))
  );
  merged.format.stories.max = Math.min(
    8,
    Math.max(2, Math.round(Number(merged.format.stories.max) || 5))
  );

  return merged;
}

export function formatDeliveryTime(time24: string | undefined): string {
  const raw = (time24 || "08:00").trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return raw;
  const hour24 = Number(match[1]);
  const minute = match[2];
  if (Number.isNaN(hour24)) return raw;
  const period = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${minute} ${period}`;
}

export function formatTimezoneShort(timezone: string | undefined): string {
  const tz = (timezone || "America/New_York").trim();
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      timeZoneName: "short",
    }).formatToParts(new Date());
    const tzPart = parts.find((p) => p.type === "timeZoneName")?.value;
    if (tzPart) return tzPart;
  } catch {
    // fallback below
  }
  return tz.replace(/_/g, " ");
}

export function formatDeliverySchedule(
  profile: NewsletterProfile,
  options?: { compact?: boolean }
): string {
  const timeLabel = formatDeliveryTime(
    profile.delivery.time_local || profile.delivery.time_et
  );
  const tzLabel = formatTimezoneShort(profile.user.timezone);
  if (options?.compact) {
    const cadence = profile.delivery.weekdays_only ? "Weekdays" : "Daily";
    return `${cadence} · ${timeLabel} ${tzLabel}`;
  }
  const cadence = profile.delivery.weekdays_only ? "weekdays" : "daily";
  return `${cadence} at ${timeLabel} ${tzLabel}`;
}

/**
 * Convert decimal topic weights into integer percentages that ALWAYS sum to 100
 * using largest-remainder rounding.
 */
export function getExactTopicPercentages(
  topics: Array<{ name: string; weight: number }>
): Record<string, number> {
  const n = topics.length;
  if (n === 0) return {};
  if (n === 1) return { [topics[0].name]: 100 };

  const totalWeight = topics.reduce((acc, t) => acc + Math.max(0, t.weight || 0), 0);
  const exact = topics.map((t) => ({
    name: t.name,
    raw: totalWeight > 0 ? (Math.max(0, t.weight || 0) / totalWeight) * 100 : 100 / n,
  }));

  const floored = exact.map((e) => ({
    name: e.name,
    val: Math.floor(e.raw),
    rem: e.raw - Math.floor(e.raw),
  }));

  let remainder = 100 - floored.reduce((acc, f) => acc + f.val, 0);
  const byRem = [...floored].sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < remainder; i++) {
    byRem[i % byRem.length].val += 1;
  }

  const out: Record<string, number> = {};
  for (const f of floored) out[f.name] = f.val;
  return out;
}

/**
 * Rebalance all topic percentages in real time when one slider moves so the
 * integer percentages ALWAYS sum to exactly 100% (each selected topic stays >= 5%).
 */
export function rebalanceTopicPercentages(
  current: Record<string, number>,
  topicNames: string[],
  changedTopic: string,
  targetPct: number
): Record<string, number> {
  const n = topicNames.length;
  if (n === 0) return {};
  if (n === 1) return { [topicNames[0]]: 100 };

  const minPct = Math.min(5, Math.floor(100 / n));
  const maxPct = 100 - minPct * (n - 1);
  const clamped = Math.min(maxPct, Math.max(minPct, Math.round(targetPct)));

  const others = topicNames.filter((name) => name !== changedTopic);
  const remaining = 100 - clamped;
  const minOthersTotal = minPct * others.length;
  const distributable = Math.max(0, remaining - minOthersTotal);

  const otherWeights = others.map((name) => Math.max(0, (current[name] ?? minPct) - minPct));
  const otherWeightSum = otherWeights.reduce((acc, v) => acc + v, 0);

  const exactOthers = others.map((name, idx) => {
    const share =
      otherWeightSum > 0
        ? (otherWeights[idx] / otherWeightSum) * distributable
        : distributable / others.length;
    const exactVal = minPct + share;
    return {
      name,
      val: Math.floor(exactVal),
      rem: exactVal - Math.floor(exactVal),
    };
  });

  let leftover = remaining - exactOthers.reduce((acc, o) => acc + o.val, 0);
  const byRem = [...exactOthers].sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < leftover; i++) {
    byRem[i % byRem.length].val += 1;
  }

  const next: Record<string, number> = { [changedTopic]: clamped };
  for (const o of exactOthers) {
    next[o.name] = o.val;
  }
  return next;
}
