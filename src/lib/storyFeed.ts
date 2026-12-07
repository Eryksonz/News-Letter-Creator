import crypto from "crypto";
import { GoogleGenAI, Type } from "@google/genai";
import { getStoryEnrichmentsFromDb, upsertStoryEnrichmentsToDb } from "./db";
import type { NewsletterProfile, StoryFeedResponse, StoryItem } from "./types";

const CURATION_MODEL_CHAIN = [
  process.env.CHAT_MODEL || "gemini-3.5-flash-lite",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.7-flash",
].filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx);

interface EnrichmentEntry {
  fetchedAt: number;
  keep: boolean;
  qualityScore: number;
  cleanSummary?: string;
  insight?: string;
}

const ENRICHMENT_CACHE = new Map<string, EnrichmentEntry>();
const ENRICHMENT_TTL_MS = 20 * 60 * 1000;

// Hard deterministic anti-slop filter (catches advice columns, listicles, gadget reviews, coupons, TV fluff, roundups)
const SLOP_TITLE_PATTERNS: RegExp[] = [
  /\bmoneyist\b/i,
  /\bweekend reads\b/i,
  /\bmorning squawk\b/i,
  /\bmad money\b/i,
  /\blightning round\b/i,
  /\bjim cramer\b/i,
  /\bcramer(?:'s| says| explains)\b/i,
  /\bdear (?:abby|moneyist|advisor|marketwatch)\b/i,
  /^["']?(?:i'm|i am|my (?:husband|wife|mom|mother|dad|father|brother|sister|son|daughter|fianc[eé]))\b/i,
  /\b(?:how much do i need to retire|retire with \$|retire at \d+|inheritance|my will|split my estate)\b/i,
  /\b(?:best credit cards?|credit score|side hustle|passive income|how to save money|budgeting tips)\b/i,
  /\b(?:promo code|coupon|black friday|cyber monday|prime day|gift guide|buying guide|buyer's guide)\b/i,
  /\b(?:% off|save \$\d+|best deals?|amazon deal|worth buying|unboxing|hands-on review)\b/i,
  /\b(?:review:|best laptops?|best phones?|best headphones?|best tvs?|smartwatch review)\b/i,
  /\b(?:what to watch|what to stream|streaming this weekend|crossword|wordle|horoscope|quiz:)\b/i,
  /\b(?:watch live|live updates|live blog|podcast:|listen now|full episode)\b/i,
  /\b(?:you won't believe|here's why everyone|things you should never|millionaire-maker|stocks to buy now)\b/i,
  /\b(?:\d+\s+(?:things|ways|reasons|habits|mistakes|secrets|stocks)\s+(?:to|you|every|that))\b/i,
  /\b(?:kardashian|celebrity|gossip|red carpet|viral tiktok|tiktok trend|dating advice|wedding cost)\b/i,
  /\b(?:weight-loss hack|diet trend|longevity hack|morning routine of)\b/i,
];

const SLOP_URL_PATTERNS: RegExp[] = [
  /\/make-it\//i,
  /\/select\//i,
  /\/personal-finance\//i,
  /\/coupons?\//i,
  /\/shopping\//i,
  /\/deals?\//i,
  /\/reviews?\//i,
  /\/videos?\//i,
  /\/podcasts?\//i,
  /\/live-updates\//i,
  /\/marketwatch-guides\//i,
  /the-moneyist/i,
  /fool\.com/i,
  /tipranks\.com/i,
  /zacks\.com/i,
  /247wallst\.com/i,
  /benzinga\.com/i,
];

const SLOP_SUMMARY_PATTERNS: RegExp[] = [
  /\bthe moneyist\b/i,
  /\bweekend reads\b/i,
  /\bcnbc make it\b/i,
  /\bsubscribe to our podcast\b/i,
  /\baffiliate commission\b/i,
  /\bwe may earn a commission\b/i,
];

const HIGH_SIGNAL_PATTERNS: RegExp[] = [
  /\$\d+(?:\.\d+)?\s*(?:b|bn|billion|m|mn|million|t|trillion)\b/i,
  /\b\d+(?:\.\d+)?\s*(?:%|bps|basis points|gw|mw)\b/i,
  /\b(?:acquisition|acquire[sd]?|merger|buyout|take-private|definitive agreement|ipo|spinoff|stake)\b/i,
  /\b(?:earnings|revenue|guidance|margin|capex|quarterly|forecast|outlook|dividend|buyback)\b/i,
  /\b(?:fed|federal reserve|ecb|boj|cpi|pce|inflation|gdp|payrolls|treasury|yield|rate cut|rate hike)\b/i,
  /\b(?:tariff|sanction|export control|antitrust|doj|ftc|sec|fda|pentagon|opec|nato|congress|law)\b/i,
  /\b(?:semiconductor|foundry|data center|hyperscaler|grid|pipeline|lng|refinery|nuclear|battery)\b/i,
];

function isSlopEntry(entry: RawFeedEntry): boolean {
  const title = entry.title.trim();
  if (title.length < 22) return true;

  // Reject clickbait ALL CAPS titles
  const letters = title.replace(/[^a-zA-Z]/g, "");
  if (letters.length > 10 && letters === letters.toUpperCase()) return true;

  for (const re of SLOP_TITLE_PATTERNS) {
    if (re.test(title)) return true;
  }
  for (const re of SLOP_URL_PATTERNS) {
    if (re.test(entry.link)) return true;
  }
  for (const re of SLOP_SUMMARY_PATTERNS) {
    if (re.test(entry.summary)) return true;
  }

  // Reject generic clickbait/listicle questions in core financial/tech beats unless institutional
  if (entry.category === "core" && /^(?:should you|could you|can you|why you should|how to)\b/i.test(title)) {
    const hasHardSignal = HIGH_SIGNAL_PATTERNS.some((re) => re.test(`${title} ${entry.summary}`));
    if (!hasHardSignal) return true;
  }

  return false;
}

function computeInstitutionalSignalBonus(text: string): number {
  let hits = 0;
  for (const re of HIGH_SIGNAL_PATTERNS) {
    if (re.test(text)) hits += 1;
  }
  return Math.min(12, hits * 3);
}

interface FeedSpec {
  name: string;
  url: string;
  topic: string;
  category: "core" | "misc" | "sports" | "custom";
  tier: 1 | 2 | 3;
  regionHint?: "US" | "GLOBAL";
}

interface RawFeedEntry {
  title: string;
  summary: string;
  link: string;
  source: string;
  publishedAt: string;
  topic: string;
  category: "core" | "misc" | "sports" | "custom";
  tier: 1 | 2 | 3;
  regionHint?: "US" | "GLOBAL";
}

const TOPIC_FEEDS: Record<string, Omit<FeedSpec, "topic" | "category">[]> = {
  Markets: [
    { name: "Financial Times", url: "https://www.ft.com/markets?format=rss", tier: 1, regionHint: "GLOBAL" },
    { name: "Bloomberg Markets", url: "https://feeds.bloomberg.com/markets/news.rss", tier: 1, regionHint: "US" },
    { name: "The Economist", url: "https://www.economist.com/finance-and-economics/rss.xml", tier: 1, regionHint: "GLOBAL" },
    { name: "CNBC Top News", url: "https://www.cnbc.com/id/100003114/device/rss/rss.html", tier: 1, regionHint: "US" },
    { name: "WSJ Markets", url: "https://feeds.content.dowjones.io/public/rss/RSSMarketsMain", tier: 1, regionHint: "US" },
    { name: "BBC Business", url: "https://feeds.bbci.co.uk/news/business/rss.xml", tier: 1, regionHint: "GLOBAL" },
    {
      name: "Reuters Markets",
      url: "https://news.google.com/rss/search?q=site%3Areuters.com+(markets+OR+stocks+OR+Fed+OR+yields+OR+earnings)+when%3A2d&hl=en-US&gl=US&ceid=US:en",
      tier: 1,
      regionHint: "US",
    },
  ],
  Energy: [
    { name: "Financial Times", url: "https://www.ft.com/energy?format=rss", tier: 1, regionHint: "GLOBAL" },
    { name: "CNBC Energy", url: "https://www.cnbc.com/id/19836768/device/rss/rss.html", tier: 1, regionHint: "US" },
    { name: "EIA Today in Energy", url: "https://www.eia.gov/rss/todayinenergy.xml", tier: 1, regionHint: "US" },
    { name: "Utility Dive", url: "https://www.utilitydive.com/feeds/news/", tier: 2, regionHint: "US" },
    {
      name: "Energy & Oil (Vetted)",
      url: "https://news.google.com/rss/search?q=(site%3Areuters.com+OR+site%3Aft.com+OR+site%3Abloomberg.com)+energy+OR+oil+OR+LNG+when%3A2d&hl=en-US&gl=US&ceid=US:en",
      tier: 1,
      regionHint: "GLOBAL",
    },
  ],
  "Tech/AI": [
    { name: "Financial Times", url: "https://www.ft.com/technology?format=rss", tier: 1, regionHint: "GLOBAL" },
    { name: "Bloomberg Tech", url: "https://feeds.bloomberg.com/technology/news.rss", tier: 1, regionHint: "US" },
    { name: "CNBC Technology", url: "https://www.cnbc.com/id/19854910/device/rss/rss.html", tier: 1, regionHint: "US" },
    { name: "TechCrunch", url: "https://techcrunch.com/feed/", tier: 2, regionHint: "US" },
    { name: "Ars Technica", url: "https://feeds.arstechnica.com/arstechnica/index", tier: 2, regionHint: "US" },
    { name: "MIT Technology Review", url: "https://www.technologyreview.com/feed/", tier: 2, regionHint: "GLOBAL" },
  ],
  Healthcare: [
    { name: "Financial Times", url: "https://www.ft.com/health?format=rss", tier: 1, regionHint: "GLOBAL" },
    { name: "STAT News", url: "https://www.statnews.com/feed/", tier: 1, regionHint: "US" },
    { name: "CNBC Health", url: "https://www.cnbc.com/id/10000108/device/rss/rss.html", tier: 1, regionHint: "US" },
    { name: "Healthcare Dive", url: "https://www.healthcaredive.com/feeds/news/", tier: 2, regionHint: "US" },
  ],
  Defense: [
    { name: "Financial Times", url: "https://www.ft.com/aerospace-defence?format=rss", tier: 1, regionHint: "GLOBAL" },
    { name: "Defense One", url: "https://www.defenseone.com/rss/all/", tier: 2, regionHint: "US" },
    { name: "Breaking Defense", url: "https://breakingdefense.com/feed/", tier: 2, regionHint: "GLOBAL" },
    {
      name: "Defense & Aerospace",
      url: "https://news.google.com/rss/search?q=(site%3Areuters.com+OR+site%3Abloomberg.com+OR+site%3Aft.com)+defense+OR+Pentagon+OR+aerospace+when%3A2d&hl=en-US&gl=US&ceid=US:en",
      tier: 1,
      regionHint: "GLOBAL",
    },
  ],
  Consumer: [
    { name: "Financial Times", url: "https://www.ft.com/retail-consumer?format=rss", tier: 1, regionHint: "GLOBAL" },
    { name: "The Economist", url: "https://www.economist.com/business/rss.xml", tier: 1, regionHint: "GLOBAL" },
    { name: "CNBC Retail", url: "https://www.cnbc.com/id/10000116/device/rss/rss.html", tier: 1, regionHint: "US" },
    { name: "Retail Dive", url: "https://www.retaildive.com/feeds/news/", tier: 2, regionHint: "US" },
    { name: "Food Dive", url: "https://www.fooddive.com/feeds/news/", tier: 2, regionHint: "US" },
  ],
  "Financial Services/Fintech": [
    { name: "Financial Times", url: "https://www.ft.com/financials?format=rss", tier: 1, regionHint: "GLOBAL" },
    { name: "Bloomberg Markets", url: "https://feeds.bloomberg.com/markets/news.rss", tier: 1, regionHint: "US" },
    { name: "CNBC Finance", url: "https://www.cnbc.com/id/10000664/device/rss/rss.html", tier: 1, regionHint: "US" },
    { name: "Banking Dive", url: "https://www.bankingdive.com/feeds/news/", tier: 2, regionHint: "US" },
    { name: "Payments Dive", url: "https://www.paymentsdive.com/feeds/news/", tier: 2, regionHint: "US" },
  ],
  "Real Estate": [
    { name: "Financial Times", url: "https://www.ft.com/property-sector?format=rss", tier: 1, regionHint: "GLOBAL" },
    { name: "CNBC Real Estate", url: "https://www.cnbc.com/id/10000115/device/rss/rss.html", tier: 1, regionHint: "US" },
    {
      name: "Real Estate & REITs",
      url: "https://news.google.com/rss/search?q=(site%3Areuters.com+OR+site%3Abloomberg.com+OR+site%3Aft.com)+(%22real+estate%22+OR+housing+OR+mortgage+OR+REIT)+when%3A2d&hl=en-US&gl=US&ceid=US:en",
      tier: 1,
      regionHint: "US",
    },
  ],
  Industrials: [
    { name: "Financial Times", url: "https://www.ft.com/industrials?format=rss", tier: 1, regionHint: "GLOBAL" },
    { name: "Bloomberg Industries", url: "https://feeds.bloomberg.com/industries/news.rss", tier: 1, regionHint: "US" },
    { name: "Supply Chain Dive", url: "https://www.supplychaindive.com/feeds/news/", tier: 2, regionHint: "GLOBAL" },
    { name: "Manufacturing Dive", url: "https://www.manufacturingdive.com/feeds/news/", tier: 2, regionHint: "US" },
    {
      name: "Industrials & Autos",
      url: "https://news.google.com/rss/search?q=(site%3Areuters.com+OR+site%3Abloomberg.com+OR+site%3Aft.com)+(manufacturing+OR+Boeing+OR+Airbus+OR+freight)+when%3A2d&hl=en-US&gl=US&ceid=US:en",
      tier: 1,
      regionHint: "GLOBAL",
    },
  ],
  Geopolitics: [
    { name: "Financial Times", url: "https://www.ft.com/world?format=rss", tier: 1, regionHint: "GLOBAL" },
    { name: "Bloomberg Politics", url: "https://feeds.bloomberg.com/politics/news.rss", tier: 1, regionHint: "US" },
    { name: "BBC World", url: "https://feeds.bbci.co.uk/news/world/rss.xml", tier: 1, regionHint: "GLOBAL" },
    { name: "The Economist", url: "https://www.economist.com/finance-and-economics/rss.xml", tier: 1, regionHint: "GLOBAL" },
    {
      name: "Global Trade & Policy",
      url: "https://news.google.com/rss/search?q=(site%3Areuters.com+OR+site%3Aft.com+OR+site%3Abloomberg.com)+(tariffs+OR+sanctions+OR+geopolitics+OR+trade)+when%3A2d&hl=en-US&gl=US&ceid=US:en",
      tier: 1,
      regionHint: "GLOBAL",
    },
  ],
  Crypto: [
    { name: "CoinDesk", url: "https://www.coindesk.com/arc/outboundfeeds/rss/", tier: 2, regionHint: "GLOBAL" },
    { name: "Financial Times", url: "https://www.ft.com/markets?format=rss", tier: 1, regionHint: "GLOBAL" },
    {
      name: "Institutional Crypto",
      url: "https://news.google.com/rss/search?q=(site%3Areuters.com+OR+site%3Abloomberg.com+OR+site%3Aft.com+OR+site%3Acnbc.com)+(bitcoin+OR+crypto+OR+ethereum+OR+stablecoin)+when%3A2d&hl=en-US&gl=US&ceid=US:en",
      tier: 1,
      regionHint: "GLOBAL",
    },
  ],
  "Climate/Renewables": [
    { name: "Financial Times", url: "https://www.ft.com/climate-capital?format=rss", tier: 1, regionHint: "GLOBAL" },
    { name: "Canary Media", url: "https://www.canarymedia.com/rss.rss", tier: 2, regionHint: "US" },
    {
      name: "Clean Energy & Grid",
      url: "https://news.google.com/rss/search?q=(site%3Areuters.com+OR+site%3Abloomberg.com+OR+site%3Aft.com)+(solar+OR+nuclear+OR+battery+OR+renewable+OR+grid)+when%3A2d&hl=en-US&gl=US&ceid=US:en",
      tier: 1,
      regionHint: "GLOBAL",
    },
  ],
};

const MISC_FEEDS: Record<string, Omit<FeedSpec, "topic" | "category">[]> = {
  Music: [
    { name: "Pitchfork News", url: "https://pitchfork.com/feed/feed-news/rss", tier: 2, regionHint: "US" },
    { name: "Billboard", url: "https://www.billboard.com/feed/", tier: 2, regionHint: "US" },
  ],
  "Movies & TV": [
    { name: "Variety", url: "https://variety.com/feed/", tier: 2, regionHint: "US" },
    { name: "Hollywood Reporter", url: "https://www.hollywoodreporter.com/feed/", tier: 2, regionHint: "US" },
  ],
  Gaming: [
    { name: "IGN", url: "https://feeds.feedburner.com/ign/games-all", tier: 2, regionHint: "GLOBAL" },
    { name: "Polygon", url: "https://www.polygon.com/rss/index.xml", tier: 2, regionHint: "US" },
  ],
  "Science & Space": [
    { name: "SpaceNews", url: "https://spacenews.com/feed/", tier: 2, regionHint: "GLOBAL" },
    { name: "NASA Breaking News", url: "https://www.nasa.gov/rss/dyn/breaking_news.rss", tier: 1, regionHint: "US" },
  ],
};

// In-memory cache per feed URL (10 minutes)
const FEED_CACHE = new Map<string, { fetchedAt: number; entries: RawFeedEntry[] }>();
const CACHE_TTL_MS = 10 * 60 * 1000;

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    });
}

function stripTags(input: string): string {
  return decodeHtmlEntities(input)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = block.match(re);
  return m ? m[1].trim() : "";
}

function extractAtomLink(block: string): string {
  const hrefMatch = block.match(/<link[^>]+href=["']([^"']+)["'][^>]*>/i);
  if (hrefMatch) return decodeHtmlEntities(hrefMatch[1].trim());
  return stripTags(extractTag(block, "link"));
}

function parseRssOrAtom(xml: string, spec: FeedSpec): RawFeedEntry[] {
  const results: RawFeedEntry[] = [];
  const itemBlocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  const entryBlocks = itemBlocks.length > 0 ? itemBlocks : xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];

  for (const block of entryBlocks.slice(0, 14)) {
    let title = stripTags(extractTag(block, "title"));
    if (!title || title.length < 12) continue;

    let source = spec.name;
    const sourceTag = stripTags(extractTag(block, "source"));
    if (sourceTag) {
      source = sourceTag;
    } else if (spec.url.includes("news.google.com") && title.includes(" - ")) {
      const parts = title.split(" - ");
      const maybeSource = parts.pop()?.trim();
      if (maybeSource && maybeSource.length < 48) {
        source = maybeSource;
        title = parts.join(" - ").trim();
      }
    }

    const link = extractAtomLink(block);
    if (!link || !link.startsWith("http")) continue;

    const rawDesc =
      extractTag(block, "description") ||
      extractTag(block, "summary") ||
      extractTag(block, "content:encoded") ||
      extractTag(block, "content");
    let summary = stripTags(rawDesc);
    // Google News RSS descriptions often repeat the title + source; clean them gracefully
    if (summary.toLowerCase().startsWith(title.toLowerCase().slice(0, 30))) {
      summary = summary.slice(title.length).replace(/^[\s\-–—|:]+/, "").trim();
    }
    if (!summary || summary.length < 24 || summary.toLowerCase() === source.toLowerCase()) {
      summary = `Reported by ${source}. Click through to read the full reporting and source details.`;
    } else if (summary.length > 320) {
      summary = `${summary.slice(0, 317).replace(/\s+\S*$/, "")}...`;
    }

    const rawDate =
      extractTag(block, "pubDate") ||
      extractTag(block, "published") ||
      extractTag(block, "updated") ||
      extractTag(block, "dc:date");
    const parsedTime = rawDate ? Date.parse(rawDate) : NaN;
    const publishedAt = Number.isFinite(parsedTime)
      ? new Date(parsedTime).toISOString()
      : new Date().toISOString();

    results.push({
      title,
      summary,
      link,
      source,
      publishedAt,
      topic: spec.topic,
      category: spec.category,
      tier: spec.tier,
      regionHint: spec.regionHint,
    });
  }

  return results;
}

async function fetchFeed(spec: FeedSpec): Promise<RawFeedEntry[]> {
  const now = Date.now();
  const cached = FEED_CACHE.get(spec.url);
  if (cached && now - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.entries.map((e) => ({
      ...e,
      topic: spec.topic,
      category: spec.category,
    }));
  }

  try {
    const res = await fetch(spec.url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; BriefingStudio/1.0; +https://briefingstudio.online)",
        Accept: "application/rss+xml, application/xml, text/xml, application/atom+xml, */*",
      },
      signal: AbortSignal.timeout(4800),
      cache: "no-store",
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const entries = parseRssOrAtom(xml, spec);
    FEED_CACHE.set(spec.url, { fetchedAt: now, entries });
    return entries;
  } catch {
    return [];
  }
}

function normalizePublisherFamily(source: string): string {
  const s = (source || "").toLowerCase().trim();
  if (!s) return "other";
  if (s.includes("wall street journal") || s.includes("wsj") || s.includes("marketwatch") || s.includes("barron")) {
    return "wsj";
  }
  if (s.includes("financial times") || s === "ft" || s.startsWith("ft ")) {
    return "ft";
  }
  if (s.includes("bloomberg")) return "bloomberg";
  if (s.includes("reuters")) return "reuters";
  if (s.includes("economist")) return "economist";
  if (s.includes("cnbc")) return "cnbc";
  if (s.includes("bbc")) return "bbc";
  if (s.includes("techcrunch")) return "techcrunch";
  if (s.includes("ars technica")) return "arstechnica";
  if (s.includes("stat news") || s === "stat") return "stat";
  if (s.includes("dive")) return s.split(" ")[0] + "-dive";
  return s.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "other";
}

function buildFeedsForProfile(profile: NewsletterProfile): FeedSpec[] {
  const specs: FeedSpec[] = [];
  const seenUrls = new Set<string>();

  const addSpec = (spec: FeedSpec) => {
    if (seenUrls.has(spec.url)) return;
    seenUrls.add(spec.url);
    specs.push(spec);
  };

  for (const topic of profile.topics) {
    const known = TOPIC_FEEDS[topic.name];
    if (known && known.length > 0) {
      // Fetch up to 6 diverse feeds per topic concurrently (FT, Bloomberg, Economist, Reuters, CNBC, WSJ, trade press)
      for (const f of known.slice(0, 6)) {
        addSpec({ ...f, topic: topic.name, category: "core" });
      }
    } else {
      // Custom topic -> Google News RSS query from search_terms or name
      const queryTerms =
        topic.search_terms && topic.search_terms.length > 0
          ? topic.search_terms.slice(0, 3).map((t) => `"${t}"`).join(" OR ")
          : `"${topic.name}"`;
      const q = encodeURIComponent(`(${queryTerms}) when:3d`);
      addSpec({
        name: `${topic.name} Desk`,
        url: `https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`,
        topic: topic.name,
        category: "custom",
        tier: 2,
        regionHint: profile.geography.global > 0.5 ? "GLOBAL" : "US",
      });
    }
  }

  for (const misc of profile.misc_topics.slice(0, 4)) {
    const known = MISC_FEEDS[misc.name];
    if (known && known.length > 0) {
      addSpec({ ...known[0], topic: misc.name, category: "misc" });
    } else {
      const q = encodeURIComponent(`"${misc.name}" when:4d`);
      addSpec({
        name: `${misc.name} Beat`,
        url: `https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`,
        topic: misc.name,
        category: "misc",
        tier: 2,
      });
    }
  }

  for (const team of profile.sports.teams.slice(0, 3)) {
    const q = encodeURIComponent(`"${team}" when:4d`);
    addSpec({
      name: `${team} Wire`,
      url: `https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`,
      topic: team,
      category: "sports",
      tier: 2,
      regionHint: "US",
    });
  }

  return specs;
}

const GLOBAL_CUES = [
  "europe",
  "eu ",
  "ecb",
  "china",
  "beijing",
  "japan",
  "boj",
  "uk ",
  "britain",
  "london",
  "opec",
  "middle east",
  "ukraine",
  "russia",
  "india",
  "asia",
  "global",
  "international",
  "nato",
  "taiwan",
  "germany",
  "france",
];

function inferRegion(text: string, hint?: "US" | "GLOBAL"): "US" | "GLOBAL" {
  const lower = text.toLowerCase();
  if (GLOBAL_CUES.some((cue) => lower.includes(cue))) return "GLOBAL";
  return hint || "US";
}

function extractKeywords(phrases: string[]): string[] {
  const stop = new Set([
    "about",
    "after",
    "their",
    "major",
    "moves",
    "today",
    "other",
    "across",
    "within",
    "deals",
    "signed",
    "shifts",
    "trends",
    "drivers",
    "news",
    "market",
    "markets",
    "global",
  ]);
  const tokens: string[] = [];
  for (const phrase of phrases) {
    for (const raw of phrase.toLowerCase().split(/[^a-z0-9+&-]+/)) {
      if (raw.length >= 3 && !stop.has(raw)) {
        tokens.push(raw);
      }
    }
  }
  return Array.from(new Set(tokens));
}

function makeStoryId(title: string, link: string): string {
  return crypto
    .createHash("sha1")
    .update(`${title.toLowerCase().trim()}|${link.split("?")[0]}`)
    .digest("hex")
    .slice(0, 12);
}

function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 56);
}

// Rich fallback library so offline / rate-limited environments still show multi-story depth
const CURATED_FALLBACK_STORIES: Record<
  string,
  Array<{
    title: string;
    summary: string;
    analysis: string;
    source: string;
    region: "US" | "GLOBAL";
    link: string;
  }>
> = {
  Markets: [
    {
      title: "Treasury yields ease as core inflation cools faster than Wall Street expected",
      summary:
        "Core CPI rose 0.2% month-over-month, slightly below consensus, pulling the 10-year Treasury yield down 6 bps and lifting rate-sensitive equities at the open.",
      analysis:
        "Softer services inflation gives the Federal Reserve breathing room without signaling an abrupt growth slowdown. Lower discount rates support long-duration growth multiples while easing refinancing pressure on investment-grade borrowers.",
      source: "Financial Times",
      region: "US",
      link: "https://www.ft.com/markets",
    },
    {
      title: "Investment-grade corporate bond issuance surges to busiest week of the quarter",
      summary:
        "Blue-chip borrowers priced over $42B in new notes as credit spreads tightened near multi-year lows and institutional funds locked in yields ahead of central bank meetings.",
      analysis:
        "CFOs are pulling forward 2026 refinancing calendars while demand from pension and insurance buyers remains deep. Tight spreads suggest credit markets see low near-term default risk despite uneven small-cap earnings.",
      source: "Bloomberg",
      region: "US",
      link: "https://www.bloomberg.com/markets",
    },
    {
      title: "European equities firm as ECB signals patience on terminal rate path",
      summary:
        "Euro Stoxx 50 banks and industrial exporters gained after policymakers pointed to moderating wage growth across Germany and France.",
      analysis:
        "A steadier European rate backdrop narrows the transatlantic growth discount that has weighed on continental multiples. Export-heavy industrials still hinge on Chinese manufacturing stimulus and tariff clarity.",
      source: "BBC Business",
      region: "GLOBAL",
      link: "https://www.bbc.com/news/business",
    },
  ],
  "Tech/AI": [
    {
      title: "Hyperscalers expand custom AI accelerator orders alongside 1.4 GW power contracts",
      summary:
        "Major cloud providers raised annual capex guidance by 14% to fund next-generation inference clusters and signed multi-year dedicated power purchase agreements.",
      analysis:
        "AI infrastructure spending is shifting from pure training clusters toward lower-latency inference tied directly to enterprise software revenue. Securing firm baseload power has become as critical a gating factor as GPU allocations.",
      source: "CNBC Technology",
      region: "US",
      link: "https://www.cnbc.com/technology/",
    },
    {
      title: "Enterprise software leaders roll out agentic workflow tiers with usage-based pricing",
      summary:
        "Leading SaaS platforms introduced autonomous task execution bundles billed per completed workflow rather than per seat, reporting early adoption across finance and support teams.",
      analysis:
        "Outcome- and consumption-based pricing helps software incumbents protect revenue even if AI automation reduces headcount per customer. Gross margins will depend heavily on model routing efficiency and inference cost curves.",
      source: "TechCrunch",
      region: "US",
      link: "https://techcrunch.com/",
    },
    {
      title: "Advanced chip packaging bottlenecks extend foundry lead times into late next year",
      summary:
        "Leading semiconductor foundries are accelerating overseas assembly investments as demand for high-bandwidth memory stacks outpaces existing cleanroom capacity.",
      analysis:
        "Packaging capacity—not just leading-edge lithography—now dictates how quickly AI labs can deploy new silicon. Suppliers of specialty substrates, testing gear, and thermal management retain strong pricing leverage.",
      source: "Ars Technica",
      region: "GLOBAL",
      link: "https://arstechnica.com/",
    },
  ],
  Energy: [
    {
      title: "Permian midstream operators sign $4.2B gathering and LNG export tie-in deal",
      summary:
        "Two Texas midstream operators agreed to merge gas-processing assets feeding Gulf Coast LNG terminals in a $4.2B cash-and-stock transaction.",
      analysis:
        "Bottlenecks moving Permian associated gas to coastal hubs have kept regional hubs trading at steep discounts to Henry Hub. Consolidating trunklines locks in fee-based cash flows ahead of next year's LNG export ramp.",
      source: "CNBC Energy",
      region: "US",
      link: "https://www.cnbc.com/energy/",
    },
    {
      title: "Grid operators flag surging data-center load forecasts across PJM and ERCOT",
      summary:
        "Regional transmission planners revised five-year peak summer load projections upward by 11% as large-load industrial and AI compute campuses queue for interconnection.",
      analysis:
        "Fast-growing baseload demand is reviving natural-gas combined-cycle builds alongside utility-scale battery deployments. Regulated utilities with constructive rate-base frameworks stand to capture multi-year capex tailwinds.",
      source: "Utility Dive",
      region: "US",
      link: "https://www.utilitydive.com/",
    },
    {
      title: "OPEC+ ministers weigh disciplined quota extension amid softer refinery margins",
      summary:
        "Crude benchmarks steadied as delegates signaled preference for extending voluntary production curbs while global distillate inventories normalize.",
      analysis:
        "Producer discipline puts a soft floor under Brent crude, though non-OPEC supply growth from the Americas continues to cap upside rallies without a sharper geopolitical supply shock.",
      source: "EIA",
      region: "GLOBAL",
      link: "https://www.eia.gov/todayinenergy/",
    },
  ],
  Healthcare: [
    {
      title: "FDA grants priority review for next-generation oral metabolic therapy after Phase 3 readout",
      summary:
        "Late-stage trial data showed statistically significant weight reduction with fewer discontinuation events than injectable rivals, prompting priority FDA review.",
      analysis:
        "An effective oral formulation removes cold-chain storage hurdles and expands primary-care adoption far beyond specialist clinics, giving payers fresh leverage across the GLP-1 class.",
      source: "STAT News",
      region: "US",
      link: "https://www.statnews.com/",
    },
    {
      title: "Large-cap pharma accelerates bolt-on oncology M&A ahead of patent cliff",
      summary:
        "Two major drugmakers announced $5B+ licensing and acquisition pacts targeting antibody-drug conjugates with mid-stage clinical validation.",
      analysis:
        "With key blockbuster exclusivities expiring later this decade, big pharma balance sheets favor de-risked clinical assets over sprawling megamergers that invite antitrust scrutiny.",
      source: "CNBC Health",
      region: "US",
      link: "https://www.cnbc.com/health-and-science/",
    },
  ],
  Defense: [
    {
      title: "Pentagon awards $3.1B multi-year contract for autonomous counter-drone systems",
      summary:
        "The Defense Department finalized a multi-year procurement award covering modular air-defense radars and low-cost interceptors for forward deployments.",
      analysis:
        "Modern air-defense economics favor low-cost interceptors over million-dollar legacy missiles, pushing primes to partner closely with software-first defense-tech firms.",
      source: "Defense One",
      region: "GLOBAL",
      link: "https://www.defenseone.com/",
    },
    {
      title: "Allied European defense budgets lift multi-year munitions and radar backlogs",
      summary:
        "NATO procurement agencies signed joint production agreements aimed at doubling artillery and air-defense interceptor output over the next 36 months.",
      analysis:
        "Multi-year sovereign commitments give prime contractors and tier-2 aerospace suppliers rare visibility to expand factory capacity without stranding capital.",
      source: "Breaking Defense",
      region: "GLOBAL",
      link: "https://breakingdefense.com/",
    },
  ],
  Consumer: [
    {
      title: "Value-focused grocery chains post 5.1% comparable sales jump as shoppers trade down",
      summary:
        "Warehouse clubs and private-label grocers outperformed expectations as households prioritized essentials and store-brand staples over discretionary apparel.",
      analysis:
        "Private-label penetration is proving sticky even as headline grocery inflation moderates, squeezing national CPG brands that relied on price hikes to defend margins.",
      source: "CNBC Retail",
      region: "US",
      link: "https://www.cnbc.com/retail/",
    },
    {
      title: "Omnichannel retailers lean into automated fulfillment hubs to protect holiday margins",
      summary:
        "National retail chains expanded micro-fulfillment automation to trim last-mile shipping costs by 12% while keeping same-day pickup conversion high.",
      analysis:
        "Supply-chain scale is widening the profitability gap between top national chains and mid-tier specialty retailers struggling with rising promotional intensity.",
      source: "Retail Dive",
      region: "US",
      link: "https://www.retaildive.com/",
    },
  ],
  "Financial Services/Fintech": [
    {
      title: "Private credit funds overtake syndicated banks on $6.8B software buyout financing",
      summary:
        "A consortium of direct lenders committed $6.8B in unitranche debt to back an enterprise software take-private, pricing tighter than competing bank terms.",
      analysis:
        "Sponsors continue to prize execution certainty and speed over marginal basis-point savings, prompting traditional Wall Street banks to build dedicated private-credit pools.",
      source: "CNBC Finance",
      region: "US",
      link: "https://www.cnbc.com/finance/",
    },
    {
      title: "Real-time B2B payment rails gain traction among mid-market corporate treasuries",
      summary:
        "Fintech infrastructure providers reported 38% year-over-year volume growth in instant settlement rails as CFOs automate invoice reconciliation.",
      analysis:
        "Modernizing accounts-payable workflows creates sticky transaction take-rates and rich cash-flow telemetry that incumbents are racing to bundle with commercial banking.",
      source: "Payments Dive",
      region: "US",
      link: "https://www.paymentsdive.com/",
    },
  ],
  "Real Estate": [
    {
      title: "Industrial warehouse and data-center REITs outperform as office refinancing wall looms",
      summary:
        "Logistics and digital-infrastructure REITs reported 96% occupancy and double-digit re-leasing spreads, contrasting sharply with rising office special servicing.",
      analysis:
        "Commercial real estate is bifurcating along secular demand lines rather than trading as a single rate-sensitive asset class.",
      source: "CNBC Real Estate",
      region: "US",
      link: "https://www.cnbc.com/real-estate/",
    },
  ],
  Industrials: [
    {
      title: "US manufacturing orders rebound on grid equipment and domestic reshoring demand",
      summary:
        "Durable-goods orders beat forecasts on strong bookings for electrical transformers, turbines, and factory automation gear.",
      analysis:
        "Electrification and industrial reshoring are creating multi-year backlogs for electrical-equipment makers insulated from short-term consumer cyclicality.",
      source: "Manufacturing Dive",
      region: "GLOBAL",
      link: "https://www.manufacturingdive.com/",
    },
  ],
  Geopolitics: [
    {
      title: "Trade negotiators outline targeted tariff exemptions for critical mineral supply chains",
      summary:
        "Senior trade officials signaled narrow exemptions for processed battery metals and semiconductor inputs while keeping broader industrial tariffs intact.",
      analysis:
        "Carve-outs for upstream inputs reduce immediate cost shocks for domestic manufacturers while preserving geopolitical pressure on finished-goods imports.",
      source: "BBC World",
      region: "GLOBAL",
      link: "https://www.bbc.com/news/world",
    },
  ],
  Crypto: [
    {
      title: "Spot Bitcoin ETFs log $620M net weekly inflow as institutional allocators rebalance",
      summary:
        "Registered investment advisers and pension mandates drove steady spot ETF inflows even as leveraged derivatives funding cooled.",
      analysis:
        "ETF wrappers have anchored a steadier institutional bid that dampens intraday retail whipsaws compared with earlier market cycles.",
      source: "CoinDesk",
      region: "GLOBAL",
      link: "https://www.coindesk.com/",
    },
  ],
  "Climate/Renewables": [
    {
      title: "Utility approves 800 MW battery-storage buildout paired with nuclear uprate",
      summary:
        "State regulators greenlit an 800-megawatt grid-scale battery project alongside a capacity uprate at an existing nuclear station to meet surging regional load growth.",
      analysis:
        "Pairing four-hour battery storage with firm carbon-free nuclear output addresses peak evening ramps more economically than new gas peakers in congested grid zones.",
      source: "Canary Media",
      region: "US",
      link: "https://www.canarymedia.com/",
    },
  ],
};

function buildFallbackEntries(profile: NewsletterProfile): RawFeedEntry[] {
  const entries: RawFeedEntry[] = [];
  const now = Date.now();
  let offsetMin = 25;

  for (const topic of profile.topics) {
    const curated = CURATED_FALLBACK_STORIES[topic.name];
    if (curated) {
      for (const c of curated) {
        entries.push({
          title: c.title,
          summary: c.summary,
          link: c.link,
          source: c.source,
          publishedAt: new Date(now - offsetMin * 60_000).toISOString(),
          topic: topic.name,
          category: "core",
          tier: 1,
          regionHint: c.region,
        });
        offsetMin += 40;
      }
    } else {
      entries.push({
        title: `Key ${topic.name} developments and institutional market moves`,
        summary: `Curated coverage tailored to your custom ${topic.name} beat (${Math.round(topic.weight * 100)}% weight), filtering out rumor and routine fluff.`,
        link: `https://news.google.com/search?q=${encodeURIComponent(topic.name)}`,
        source: `${topic.name} Desk`,
        publishedAt: new Date(now - offsetMin * 60_000).toISOString(),
        topic: topic.name,
        category: "custom",
        tier: 2,
      });
      offsetMin += 35;
    }
  }

  for (const misc of profile.misc_topics) {
    entries.push({
      title: `${misc.name} Highlights: Top industry releases, deals, and notable moves`,
      summary: `Filtered briefing for ${misc.name}, surfacing verified announcements and cultural milestones while skipping clickbait.`,
      link: `https://news.google.com/search?q=${encodeURIComponent(misc.name)}`,
      source: `${misc.name} Beat`,
      publishedAt: new Date(now - offsetMin * 60_000).toISOString(),
      topic: misc.name,
      category: "misc",
      tier: 2,
    });
    offsetMin += 30;
  }

  for (const team of profile.sports.teams) {
    entries.push({
      title: `${team}: Roster updates, major moves, and latest performance outlook`,
      summary: `Tracking high-signal ${team} developments—major signings, trades, injury reports, and game recaps.`,
      link: `https://news.google.com/search?q=${encodeURIComponent(team)}`,
      source: "Sports Wire",
      publishedAt: new Date(now - offsetMin * 60_000).toISOString(),
      topic: team,
      category: "sports",
      tier: 2,
      regionHint: "US",
    });
    offsetMin += 30;
  }

  return entries;
}

async function curateAndAnalyzeWithGemini(
  candidates: StoryItem[],
  profile: NewsletterProfile
): Promise<{
  results: Map<string, EnrichmentEntry>;
  usedAi: boolean;
}> {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  const now = Date.now();
  const ignoreSig = crypto
    .createHash("sha1")
    .update((profile.ignore || []).join("|").toLowerCase())
    .digest("hex")
    .slice(0, 8);

  const results = new Map<string, EnrichmentEntry>();
  const memoryMissed: StoryItem[] = [];

  for (const item of candidates) {
    // Curated fallback items already have editorial analysis
    if (!item.isLive && item.analysis) {
      results.set(item.id, {
        fetchedAt: now,
        keep: true,
        qualityScore: 8,
        cleanSummary: item.summary,
        insight: item.analysis,
      });
      continue;
    }

    const cacheKey = `v2:${item.id}:${ignoreSig}`;
    const hit = ENRICHMENT_CACHE.get(cacheKey);
    if (hit && now - hit.fetchedAt < ENRICHMENT_TTL_MS) {
      results.set(item.id, hit);
    } else {
      memoryMissed.push(item);
    }
  }

  // Shared Neon Postgres cache across serverless containers & users (6h TTL)
  const uncached: StoryItem[] = [];
  if (memoryMissed.length > 0) {
    const dbHits = await getStoryEnrichmentsFromDb(
      memoryMissed.map((it) => `v2:${it.id}:${ignoreSig}`),
      6
    );
    for (const item of memoryMissed) {
      const cacheKey = `v2:${item.id}:${ignoreSig}`;
      const row = dbHits.get(cacheKey);
      if (row) {
        const entry: EnrichmentEntry = {
          fetchedAt: now,
          keep: Boolean(row.keep),
          qualityScore: Number(row.quality_score || 0),
          cleanSummary: row.clean_summary || undefined,
          insight: row.insight || undefined,
        };
        ENRICHMENT_CACHE.set(cacheKey, entry);
        results.set(item.id, entry);
      } else {
        uncached.push(item);
      }
    }
  }

  const groqKey = (process.env.GROQ_API_KEY || "").trim();

  if (uncached.length === 0) {
    return { results, usedAi: Boolean(apiKey || groqKey) };
  }

  if (!apiKey && !groqKey) {
    return { results, usedAi: false };
  }

  const batch = uncached.slice(0, 22);

  const topicsDesc = profile.topics
    .map(
      (t) =>
        `- ${t.name} (${Math.round(t.weight * 100)}% weight): ${(t.focus || []).slice(0, 2).join("; ")}`
    )
    .join("\n");
  const ignoreDesc = (profile.ignore || []).map((x) => `- ${x}`).join("\n");

  const itemsText = batch
    .map(
      (s, i) =>
        `[${i + 1}] Topic: ${s.topic} | Source: ${s.source}\nTitle: ${s.title}\nSnippet: ${s.summary}`
    )
    .join("\n\n");

  const systemInstruction = `You are a strict Financial Times / Wall Street Journal managing editor curating a personalized executive briefing and "More Stories" feed.

YOUR TWO JOBS FOR EACH CANDIDATE STORY:
1. RUTHLESSLY FILTER OUT SLOP (set keep=false, qualityScore<=4):
   - REJECT personal finance advice columns ("The Moneyist", reader letters, retirement/estate advice, budgeting tips, side hustles).
   - REJECT weekend roundups, digest lists ("Weekend Reads", "5 things to know"), podcasts, video teasers, TV punditry (Cramer, talking heads).
   - REJECT routine consumer gadget reviews, shopping deals, promo guides, unboxing, software minor patch notes.
   - REJECT celebrity gossip, viral social media drama, unsourced rumors, thin clickbait, or fluff that has no real business, economic, policy, or industry substance.
   - REJECT anything matching the reader's Ignore List:
${ignoreDesc || "- pop culture gossip, unsourced rumors, routine gadget reviews"}
   - KEEP ONLY substantive, factual reporting on real events, deals, earnings, policy, infrastructure, research, regulation, or meaningful industry shifts (qualityScore 6-10).

2. WRITE A CRISP SUMMARY AND AN IN-DEPTH TAKEAWAY (for every kept story):
   - cleanSummary: 2 neutral, fact-dense sentences summarizing what happened based STRICTLY on the Title and Snippet (never invent numbers, dates, or quotes not in the input).
   - insight: 4 thorough, plain-English analytical sentences (3 to 5 sentences, aiming squarely for 4) that read like an FT Lex or institutional desk note:
     (1) explain the underlying structural driver or catalyst behind the move,
     (2) unpack the business, financial, or market mechanism (margins, pricing power, capital allocation, balance sheets, or regulatory leverage),
     (3) place it in broader sector or macro context (how competitors, peers, or policymakers are positioned), and
     (4) spell out concrete second-order knock-on effects or what signals to watch next.
     Ground every claim in the story's facts with ZERO invented numbers and ZERO generic filler like "This is an important development to watch."

READER'S ACTIVE TOPICS:
${topicsDesc}`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      items: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            idx: { type: Type.INTEGER },
            keep: { type: Type.BOOLEAN },
            qualityScore: { type: Type.INTEGER },
            cleanSummary: { type: Type.STRING },
            insight: { type: Type.STRING },
          },
          required: ["idx", "keep", "qualityScore"],
        },
      },
    },
    required: ["items"],
  };

  const applyParsedItems = async (
    items: Array<{
      idx: number;
      keep: boolean;
      qualityScore: number;
      cleanSummary?: string;
      insight?: string;
    }>
  ) => {
    const toPersist: Array<{
      cacheKey: string;
      keep: boolean;
      qualityScore: number;
      cleanSummary?: string;
      insight?: string;
    }> = [];

    for (const row of items) {
      const story = batch[row.idx - 1];
      if (!story) continue;
      const cacheKey = `v2:${story.id}:${ignoreSig}`;
      const entry: EnrichmentEntry = {
        fetchedAt: now,
        keep: Boolean(row.keep) && Number(row.qualityScore || 0) >= 6,
        qualityScore: Math.max(0, Math.min(10, Math.round(Number(row.qualityScore || 0)))),
        cleanSummary: row.cleanSummary?.trim() || undefined,
        insight: row.insight?.trim() || undefined,
      };
      ENRICHMENT_CACHE.set(cacheKey, entry);
      results.set(story.id, entry);
      toPersist.push({
        cacheKey,
        keep: entry.keep,
        qualityScore: entry.qualityScore,
        cleanSummary: entry.cleanSummary,
        insight: entry.insight,
      });
    }

    await upsertStoryEnrichmentsToDb(toPersist);
  };

  if (apiKey) {
    const ai = new GoogleGenAI({ apiKey });
    for (const model of CURATION_MODEL_CHAIN) {
      try {
        const resp = await ai.models.generateContent({
          model,
          contents: `Evaluate and analyze these ${batch.length} stories:\n\n${itemsText}`,
          config: {
            systemInstruction,
            temperature: 0.2,
            responseMimeType: "application/json",
            responseSchema,
          },
        });

        const raw = (resp.text || "").trim();
        if (!raw) throw new Error("Empty curation response");
        const parsed = JSON.parse(raw) as {
          items?: Array<{
            idx: number;
            keep: boolean;
            qualityScore: number;
            cleanSummary?: string;
            insight?: string;
          }>;
        };

        if (!Array.isArray(parsed.items)) throw new Error("Missing items array");
        await applyParsedItems(parsed.items);
        return { results, usedAi: true };
      } catch {
        continue;
      }
    }
  }

  // Automatic free-tier failover to Groq when Gemini is busy or rate-limited
  if (groqKey) {
    for (const gModel of ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"]) {
      try {
        const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${groqKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: gModel,
            temperature: 0.2,
            response_format: { type: "json_object" },
            messages: [
              {
                role: "system",
                content: `${systemInstruction}\n\nReturn ONLY a JSON object with shape {"items":[{"idx":1,"keep":true,"qualityScore":8,"cleanSummary":"...","insight":"..."}]}.`,
              },
              {
                role: "user",
                content: `Evaluate and analyze these ${batch.length} stories:\n\n${itemsText}`,
              },
            ],
          }),
          signal: AbortSignal.timeout(25000),
        });
        if (!res.ok) continue;
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const raw = (json.choices?.[0]?.message?.content || "").trim();
        if (!raw) continue;
        const parsed = JSON.parse(raw) as {
          items?: Array<{
            idx: number;
            keep: boolean;
            qualityScore: number;
            cleanSummary?: string;
            insight?: string;
          }>;
        };
        if (!Array.isArray(parsed.items)) continue;
        await applyParsedItems(parsed.items);
        return { results, usedAi: true };
      } catch {
        continue;
      }
    }
  }

  return { results, usedAi: false };
}

export async function getPersonalizedStories(
  profile: NewsletterProfile,
  options?: {
    boostedTopics?: string[];
    dismissedIds?: string[];
    refresh?: boolean;
  }
): Promise<StoryFeedResponse> {
  const feeds = buildFeedsForProfile(profile);
  if (options?.refresh) {
    for (const f of feeds) {
      FEED_CACHE.delete(f.url);
    }
    ENRICHMENT_CACHE.clear();
  }

  const settled = await Promise.allSettled(feeds.map((f) => fetchFeed(f)));
  const liveEntries: RawFeedEntry[] = [];
  let liveSourceCount = 0;

  for (const r of settled) {
    if (r.status === "fulfilled" && r.value.length > 0) {
      liveSourceCount += 1;
      liveEntries.push(...r.value);
    }
  }

  const fallbackEntries = buildFallbackEntries(profile);
  const usingLive = liveEntries.length >= 4;
  const combined: Array<RawFeedEntry & { isLive: boolean; analysis?: string }> = [];

  if (liveEntries.length > 0) {
    for (const e of liveEntries) {
      combined.push({ ...e, isLive: true });
    }
  }

  // Ensure every selected topic has at least some stories even if its specific RSS feed timed out
  const topicsWithLive = new Set(liveEntries.map((e) => e.topic.toLowerCase()));
  for (const fb of fallbackEntries) {
    if (!usingLive || !topicsWithLive.has(fb.topic.toLowerCase())) {
      const curatedMatch = CURATED_FALLBACK_STORIES[fb.topic]?.find((c) => c.title === fb.title);
      combined.push({
        ...fb,
        isLive: false,
        analysis: curatedMatch?.analysis,
      });
    }
  }

  const dismissedSet = new Set(options?.dismissedIds || []);
  const boostedSet = new Set((options?.boostedTopics || []).map((t) => t.toLowerCase()));
  const ignoreTerms = extractKeywords(profile.ignore || []);

  const topicMeta = new Map(
    profile.topics.map((t) => [
      t.name.toLowerCase(),
      {
        weight: t.weight,
        keywords: extractKeywords([...(t.focus || []), ...(t.search_terms || []), t.name]),
      },
    ])
  );

  const seenTitleKeys = new Set<string>();
  const preFilteredItems: StoryItem[] = [];
  let filteredOutCount = 0;

  for (const entry of combined) {
    const titleKey = normalizeTitleKey(entry.title);
    if (!titleKey || seenTitleKeys.has(titleKey)) continue;
    seenTitleKeys.add(titleKey);

    const id = makeStoryId(entry.title, entry.link);
    if (dismissedSet.has(id)) continue;

    // Layer 1: Deterministic anti-slop gate
    if (entry.isLive && isSlopEntry(entry)) {
      filteredOutCount += 1;
      continue;
    }

    const fullText = `${entry.title} ${entry.summary}`.toLowerCase();

    // Filter out strong ignore-list hits
    const ignoreHit = ignoreTerms.find((term) => term.length >= 4 && fullText.includes(term));
    if (ignoreHit && entry.isLive) {
      filteredOutCount += 1;
      continue;
    }

    const region = inferRegion(fullText, entry.regionHint);
    const meta = topicMeta.get(entry.topic.toLowerCase());
    const weight = meta?.weight ?? (entry.category === "misc" || entry.category === "sports" ? 0.25 : 0.2);

    // Compute personalized match score (0..99)
    let score = 48;
    const reasons: string[] = [];

    // 1. Topic weight influence (up to +24)
    const weightBoost = Math.min(24, Math.round(weight * 44));
    score += weightBoost;
    if (meta) {
      reasons.push(`${entry.topic} (${Math.round(weight * 100)}% weight)`);
    } else {
      reasons.push(entry.category === "sports" ? `Team: ${entry.topic}` : `Beat: ${entry.topic}`);
    }

    // 2. Focus / custom search keyword match (up to +14)
    if (meta && meta.keywords.length > 0) {
      const matched = meta.keywords.filter((kw) => fullText.includes(kw));
      if (matched.length > 0) {
        score += Math.min(14, matched.length * 4);
        reasons.push(`Matches: ${matched.slice(0, 2).join(", ")}`);
      }
    }

    // 3. Institutional signal bonus (up to +12)
    const sigBonus = computeInstitutionalSignalBonus(`${entry.title} ${entry.summary}`);
    score += sigBonus;

    // 4. Geography preference alignment (up to +7)
    const geoAffinity = region === "US" ? profile.geography.us : profile.geography.global;
    score += Math.round(geoAffinity * 7);

    // 5. Source tier & recency
    if (entry.tier === 1) score += 5;
    else if (entry.tier === 2) score += 2;

    const ageHours = Math.max(0, (Date.now() - Date.parse(entry.publishedAt)) / 3_600_000);
    if (ageHours < 6) score += 4;
    else if (ageHours < 24) score += 2;
    else if (ageHours > 72) score -= 5;

    // 6. User interactive boost
    if (boostedSet.has(entry.topic.toLowerCase())) {
      score += 7;
      reasons.push("Boosted interest");
    }

    const clampedScore = Math.max(45, Math.min(99, Math.round(score)));

    preFilteredItems.push({
      id,
      title: entry.title,
      summary: entry.summary,
      analysis: entry.analysis,
      link: entry.link,
      source: entry.source,
      topic: entry.topic,
      category: entry.category,
      region,
      publishedAt: entry.publishedAt,
      tier: entry.tier,
      score: clampedScore,
      matchReasons: reasons.slice(0, 3),
      isLive: entry.isLive,
    });
  }

  // Sort pre-filtered candidates by relevance + signal strength
  preFilteredItems.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
  });

  // Select top balanced candidate pool (~22 stories) for Layer 2 AI Editorial Gatekeeper & In-Depth Takeaway
  // Enforce publisher diversity so no single outlet (e.g., WSJ) floods the candidate pool
  const poolForAi: StoryItem[] = [];
  const poolIds = new Set<string>();
  const perTopicQuota = Math.max(5, Math.ceil(22 / Math.max(1, profile.topics.length)));
  const topicPoolCount = new Map<string, number>();
  const poolPubCount = new Map<string, number>();
  const poolTopicPubCount = new Map<string, number>();

  // Pass 1: diverse publishers (max 2 per publisher per topic, max 4 per publisher overall)
  for (const item of preFilteredItems) {
    if (poolForAi.length >= 22) break;
    const key = item.topic.toLowerCase();
    const pub = normalizePublisherFamily(item.source);
    const tpKey = `${key}:${pub}`;
    const cur = topicPoolCount.get(key) || 0;
    if (
      cur < perTopicQuota &&
      (poolPubCount.get(pub) || 0) < 4 &&
      (poolTopicPubCount.get(tpKey) || 0) < 2
    ) {
      poolForAi.push(item);
      poolIds.add(item.id);
      topicPoolCount.set(key, cur + 1);
      poolPubCount.set(pub, (poolPubCount.get(pub) || 0) + 1);
      poolTopicPubCount.set(tpKey, (poolTopicPubCount.get(tpKey) || 0) + 1);
    }
  }
  // Pass 2: fill any remaining topic quota if unique publishers ran out
  for (const item of preFilteredItems) {
    if (poolForAi.length >= 22) break;
    if (poolIds.has(item.id)) continue;
    const key = item.topic.toLowerCase();
    const cur = topicPoolCount.get(key) || 0;
    if (cur < perTopicQuota) {
      poolForAi.push(item);
      poolIds.add(item.id);
      topicPoolCount.set(key, cur + 1);
    }
  }
  // Pass 3: top up to 22 overall
  for (const item of preFilteredItems) {
    if (poolForAi.length >= 22) break;
    if (!poolIds.has(item.id)) {
      poolForAi.push(item);
      poolIds.add(item.id);
    }
  }

  // Layer 2: Gemini strict editorial filter & slight analysis enrichment
  const { results: aiMap, usedAi } = await curateAndAnalyzeWithGemini(poolForAi, profile);

  const scoredItems: StoryItem[] = [];
  for (const item of poolForAi) {
    const curated = aiMap.get(item.id);
    if (usedAi && curated) {
      if (!curated.keep || curated.qualityScore < 6) {
        filteredOutCount += 1;
        continue;
      }
      // Blend editorial quality score into final match score
      const qualityBonus = (curated.qualityScore - 6) * 3;
      scoredItems.push({
        ...item,
        summary: curated.cleanSummary || item.summary,
        analysis: curated.insight || item.analysis,
        qualityScore: curated.qualityScore,
        score: Math.max(55, Math.min(99, Math.round(item.score * 0.85 + 12 + qualityBonus))),
      });
    } else if (!usedAi) {
      // Without AI, require a meaningful summary rather than thin link stubs
      if (item.isLive && item.summary.startsWith("Reported by ")) {
        filteredOutCount += 1;
        continue;
      }
      scoredItems.push(item);
    }
  }

  // Re-sort vetted stories
  scoredItems.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
  });

  // Allocate core edition stories strictly respecting topic weights, max stories, AND publisher diversity
  const maxStories = Math.min(8, Math.max(2, profile.format.stories.max || 5));
  const coreCandidates = scoredItems.filter((s) => s.category === "core" || s.category === "custom");
  const sortedTopics = [...profile.topics].sort((a, b) => b.weight - a.weight);

  const editionStories: StoryItem[] = [];
  const usedIds = new Set<string>();
  const editionPubCount = new Map<string, number>();
  const topicTaken = new Map<string, number>();

  const slotTargets = sortedTopics.map((t) => ({
    name: t.name,
    slots: Math.max(1, Math.round(t.weight * maxStories)),
  }));

  const canTakeForEdition = (story: StoryItem, maxPerPub: number): boolean => {
    if (usedIds.has(story.id)) return false;
    const pub = normalizePublisherFamily(story.source);
    return (editionPubCount.get(pub) || 0) < maxPerPub;
  };

  const addEditionStory = (story: StoryItem) => {
    const pub = normalizePublisherFamily(story.source);
    editionStories.push(story);
    usedIds.add(story.id);
    editionPubCount.set(pub, (editionPubCount.get(pub) || 0) + 1);
    const tKey = story.topic.toLowerCase();
    topicTaken.set(tKey, (topicTaken.get(tKey) || 0) + 1);
  };

  // Pass 1: fill topic slots preferring unique publishers (max 1 story per publication in the edition)
  for (const maxPerPub of [1, 2, 99]) {
    for (const target of slotTargets) {
      const tKey = target.name.toLowerCase();
      for (const story of coreCandidates) {
        if (editionStories.length >= maxStories) break;
        if ((topicTaken.get(tKey) || 0) >= target.slots) break;
        if (story.topic.toLowerCase() !== tKey) continue;
        if (!canTakeForEdition(story, maxPerPub)) continue;
        addEditionStory(story);
      }
    }
    if (editionStories.length >= maxStories) break;
  }

  // Backfill any remaining edition slots, still preferring unique publishers first
  for (const maxPerPub of [1, 2, 99]) {
    for (const story of coreCandidates) {
      if (editionStories.length >= maxStories) break;
      if (!canTakeForEdition(story, maxPerPub)) continue;
      addEditionStory(story);
    }
    if (editionStories.length >= maxStories) break;
  }

  // Misc & sports stories for the edition's culture/sports sections
  const miscStories = scoredItems
    .filter((s) => s.category === "misc" || s.category === "sports")
    .slice(0, 6);

  // More Stories For You: high-signal vetted stories only (capped at 16, publisher-balanced)
  const remaining = scoredItems.filter((s) => !usedIds.has(s.id));
  const byTopic = new Map<string, StoryItem[]>();
  for (const item of remaining) {
    const key = item.topic;
    const arr = byTopic.get(key) || [];
    arr.push(item);
    byTopic.set(key, arr);
  }

  const moreStories: StoryItem[] = [];
  const morePubCount = new Map<string, number>();
  const topicOrder = [
    ...sortedTopics.map((t) => t.name),
    ...profile.misc_topics.map((m) => m.name),
    ...profile.sports.teams,
  ];
  const orderedKeys = Array.from(new Set([...topicOrder, ...byTopic.keys()]));

  let round = 0;
  while (moreStories.length < 16 && round < 8) {
    let addedInRound = 0;
    for (const key of orderedKeys) {
      const list = byTopic.get(key);
      if (!list || list.length === 0) continue;
      const tMeta = topicMeta.get(key.toLowerCase());
      const takeCount = tMeta && tMeta.weight >= 0.4 && round < 2 ? 2 : 1;
      for (let i = 0; i < takeCount && list.length > 0 && moreStories.length < 16; i++) {
        // Prefer an outlet that hasn't hit 3 stories in More Stories yet
        let pickIdx = list.findIndex(
          (cand) => (morePubCount.get(normalizePublisherFamily(cand.source)) || 0) < 3
        );
        if (pickIdx === -1) pickIdx = 0;
        const [next] = list.splice(pickIdx, 1);
        if (next) {
          const pub = normalizePublisherFamily(next.source);
          moreStories.push(next);
          morePubCount.set(pub, (morePubCount.get(pub) || 0) + 1);
          addedInRound += 1;
        }
      }
    }
    if (addedInRound === 0) break;
    round += 1;
  }

  const liveCountInOutput = [...editionStories, ...moreStories].filter((s) => s.isLive).length;
  const totalInOutput = editionStories.length + moreStories.length;
  const mode: StoryFeedResponse["mode"] =
    liveCountInOutput === 0
      ? "curated"
      : liveCountInOutput === totalInOutput
      ? "live"
      : "mixed";

  return {
    editionStories,
    moreStories,
    miscStories,
    fetchedAt: new Date().toISOString(),
    liveSourceCount,
    mode,
    aiCurated: usedAi,
    filteredOutCount,
  };
}
