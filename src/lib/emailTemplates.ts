import { MARKET_ASSETS } from "./catalog";
import type { NewsletterProfile, StoryItem } from "./types";

const NAVY = "#1e3a8a";
const BLUE = "#2563eb";
const SLATE_900 = "#0f172a";
const SLATE_800 = "#1e293b";
const SLATE_700 = "#334155";
const SLATE_500 = "#64748b";
const SLATE_300 = "#cbd5e1";
const SLATE_200 = "#e2e8f0";
const SLATE_50 = "#f8fafc";
const BG_PAGE = "#f1f5f9";
const WHITE = "#ffffff";

function esc(s: string): string {
  return (s || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function sectionHeading(title: string, topMargin = 26): string {
  return `<h2 class="sec-head" style="font-size:15px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:${NAVY};margin:${topMargin}px 0 10px 0;padding-bottom:6px;border-bottom:2px solid ${NAVY};">${esc(title)}</h2>`;
}

function inlineSparklineSvg(positive: boolean): string {
  const stroke = "#3b82f6";
  const points = positive
    ? "4,34 26,30 48,32 70,25 92,27 114,20 136,22 158,16 180,18 202,12 224,14 252,7"
    : "4,10 26,13 48,11 70,18 92,16 114,22 136,20 158,26 180,25 202,31 224,29 252,35";
  const fillPts = `${points} 252,42 4,42`;
  const lastPt = points.split(" ").pop()!.split(",");
  return `<svg width="260" height="44" viewBox="0 0 260 44" xmlns="http://www.w3.org/2000/svg" style="display:block;max-width:260px;width:100%;height:auto;margin:6px 0 4px 0;">
    <polygon points="${fillPts}" fill="${stroke}" fill-opacity="0.12" />
    <polyline points="${points}" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    <circle cx="${lastPt[0]}" cy="${lastPt[1]}" r="3" fill="${stroke}" />
  </svg>`;
}

const SAMPLE_STORIES_BY_TOPIC: Record<
  string,
  { headline: string; summary: string; analysis: string; source: string; region: "US" | "GLOBAL" }
> = {
  Markets: {
    headline: "Treasury yields ease as core inflation cools faster than Wall Street expected",
    summary:
      "Core CPI rose 0.2% month-over-month, slightly below consensus, pushing the 10-year yield down 6 bps and lifting rate-sensitive equities at the open. Fed funds futures now price higher odds of a measured cut next quarter.",
    analysis:
      "Softer services inflation gives the Federal Reserve breathing room without signaling an abrupt growth slowdown. Lower discount rates support long-duration growth multiples while easing refinancing pressure on investment-grade corporate borrowers. Watch credit spreads and bank net-interest guidance for confirmation that financial conditions are loosening orderly.",
    source: "Financial Times",
    region: "US",
  },
  Energy: {
    headline: "Permian midstream operators sign $4.2B gathering and LNG export tie-in deal",
    summary:
      "Two Texas midstream operators agreed to merge gas-processing assets feeding Gulf Coast LNG terminals in a $4.2 billion cash-and-stock transaction. Management cited rising feedgas demand from newly commissioned liquefaction trains.",
    analysis:
      "Bottlenecks moving Permian associated gas to coastal export hubs have kept regional hubs trading at steep discounts to Henry Hub. Consolidating trunklines locks in fee-based cash flows and gives producers firmer takeaway capacity ahead of next year's LNG ramp. Smaller standalone gatherers now face pressure to pair up or forfeit long-term volume commitments.",
    source: "Bloomberg",
    region: "US",
  },
  "Tech/AI": {
    headline: "Hyperscalers expand custom AI accelerator orders alongside 1.4 GW power contracts",
    summary:
      "Major cloud providers raised annual capex guidance by 14% to fund next-generation inference clusters and signed multi-year dedicated power purchase agreements. Supply-chain checks point to tight advanced-packaging capacity through year-end.",
    analysis:
      "AI infrastructure spending is shifting from pure training clusters toward lower-latency inference capacity tied directly to enterprise software revenue. Securing firm baseload power has become as critical a gating factor as GPU allocations, turning grid interconnects into a durable competitive moat for the largest cloud balance sheets.",
    source: "Wall Street Journal",
    region: "US",
  },
  Healthcare: {
    headline: "FDA grants priority review for next-generation oral metabolic therapy after Phase 3 readout",
    summary:
      "Late-stage trial data showed statistically significant weight reduction with fewer discontinuation events than injectable rivals, prompting priority FDA review. Shares across competing obesity-drug developers traded mixed on the readout.",
    analysis:
      "An effective oral formulation removes cold-chain storage hurdles and expands primary-care adoption far beyond specialist clinics. Payers gain fresh leverage to negotiate rebates across the GLP-1 class, shifting competitive advantage toward manufacturers with scalable small-molecule supply chains.",
    source: "STAT News",
    region: "US",
  },
  Defense: {
    headline: "Pentagon awards $3.1B multi-year contract for autonomous counter-drone systems",
    summary:
      "The Defense Department finalized a multi-year procurement award covering modular air-defense radars and low-cost interceptors for forward deployments. Initial deliveries begin within nine months under accelerated acquisition rules.",
    analysis:
      "Modern air-defense economics favor lower-cost interceptors over million-dollar legacy missiles, forcing traditional primes to partner with software-first defense-tech firms. Multi-year funding gives suppliers predictability to expand domestic munitions lines and signals sustained NATO co-procurement demand.",
    source: "Defense News",
    region: "GLOBAL",
  },
  Consumer: {
    headline: "Value-focused grocery chains post 5.1% comparable sales jump as shoppers trade down",
    summary:
      "Warehouse clubs and private-label grocers outperformed expectations this quarter as households prioritized essentials and store-brand staples over discretionary apparel. Inventory levels closed 4% cleaner than a year ago.",
    analysis:
      "Private-label penetration is proving sticky even as headline grocery inflation moderates, squeezing national CPG brands that relied on price hikes to defend margins. Retailers with scale logistics and membership fee income are capturing share while mid-tier department stores face steeper promotional costs.",
    source: "CNBC",
    region: "US",
  },
  "Financial Services/Fintech": {
    headline: "Private credit funds overtake syndicated banks on $6.8B software buyout financing",
    summary:
      "A consortium of direct lenders committed $6.8 billion in unitranche debt to back an enterprise software take-private, pricing tighter than competing bank syndication terms. Deal volume in upper-middle-market private credit reached a quarterly record.",
    analysis:
      "Sponsors continue to prize execution certainty and speed over marginal basis-point savings from broadly syndicated loans. Traditional Wall Street desks are responding by launching their own dedicated private-credit pools, blurring the boundary between bank balance sheets and institutional asset managers.",
    source: "Bloomberg",
    region: "US",
  },
  "Real Estate": {
    headline: "Industrial warehouse and data-center REITs outperform as office refinancing wall looms",
    summary:
      "Logistics and digital-infrastructure REITs reported 96% occupancy and double-digit re-leasing spreads, contrasting sharply with rising special-servicing rates across older Class-B office towers.",
    analysis:
      "Commercial real estate is bifurcating along secular demand lines rather than moving as a single rate-sensitive trade. Well-capitalized REITs with low near-term debt maturities can acquire distressed assets at steep discounts while regional banks continue working through legacy office exposures.",
    source: "WSJ",
    region: "US",
  },
  Industrials: {
    headline: "US manufacturing orders rebound on grid equipment and domestic reshoring demand",
    summary:
      "Durable-goods orders beat forecasts on strong bookings for electrical transformers, turbines, and factory automation gear. Container freight rates held steady despite longer routing around Red Sea chokepoints.",
    analysis:
      "Electrification and industrial reshoring are creating multi-year backlogs for electrical-equipment makers insulated from short-term consumer cyclicality. Lead times on high-voltage transformers remain stretched, keeping pricing power firm across top-tier industrial suppliers.",
    source: "Reuters",
    region: "GLOBAL",
  },
  Geopolitics: {
    headline: "Trade negotiators outline targeted tariff exemptions for critical mineral supply chains",
    summary:
      "Senior trade officials signaled narrow exemptions for processed battery metals and semiconductor inputs while keeping broader industrial tariffs intact. Allied capitals welcomed the framework ahead of next month's summit.",
    analysis:
      "Carve-outs for upstream inputs reduce immediate cost shocks for domestic manufacturers while preserving geopolitical pressure on finished-goods imports. Companies that diversified sourcing across Mexico, Southeast Asia, and allied mining hubs gain a clear margin edge.",
    source: "Financial Times",
    region: "GLOBAL",
  },
  Crypto: {
    headline: "Spot Bitcoin ETFs log $620M net weekly inflow as institutional allocators rebalance",
    summary:
      "Registered investment advisers and pension mandates drove steady spot ETF inflows even as leveraged derivatives funding cooled. Custody volumes at regulated venues hit a six-month high.",
    analysis:
      "ETF wrappers have anchored a steadier institutional bid that dampens intraday retail whipsaws compared with earlier cycles. Clearer stablecoin legislation remains the next catalyst for traditional banks looking to expand tokenized settlement rails.",
    source: "CoinDesk",
    region: "GLOBAL",
  },
  "Climate/Renewables": {
    headline: "Utility approves 800 MW battery-storage buildout paired with nuclear uprate",
    summary:
      "State regulators greenlit an 800-megawatt grid-scale battery project alongside a capacity uprate at an existing nuclear station to meet surging regional load growth.",
    analysis:
      "Pairing four-hour battery storage with firm carbon-free nuclear output addresses peak evening ramps more economically than new gas peakers in congested grid zones. Developers with cleared interconnection queues command widening valuation premiums.",
    source: "Canary Media",
    region: "US",
  },
};

export function renderPreviewNewsletterHtml(
  profile: NewsletterProfile,
  manageUrl?: string,
  liveContent?: {
    editionStories?: StoryItem[];
    miscStories?: StoryItem[];
    moreStories?: StoryItem[];
  }
): string {
  const dateLabel = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const secSet = new Set(profile.format.sections);
  const title = profile.newsletter_title || `${profile.user.name || "Your"}'s Daily Briefing`;
  const readerName = profile.user.name || "Reader";

  const selectedAssets = [
    ...profile.markets.indexes,
    ...profile.markets.commodities,
  ]
    .map((id) => MARKET_ASSETS.find((a) => a.id === id))
    .filter((a): a is NonNullable<typeof a> => Boolean(a));

  const indexes = selectedAssets.filter((a) => a.group === "index");
  const commodities = selectedAssets.filter((a) => a.group === "commodity");

  let first = true;
  const topM = () => {
    if (first) {
      first = false;
      return 0;
    }
    return 26;
  };

  // 1. Market Snapshot
  let snapshotHtml = "";
  if (secSet.has("market_snapshot") && selectedAssets.length > 0) {
    const rows = selectedAssets
      .map((a) => {
        const color = a.positive ? "#16a34a" : "#dc2626";
        return `<tr>
          <td class="txt-main row-bdr" style="padding:8px 4px;border-bottom:1px solid ${SLATE_200};font-size:14px;color:${SLATE_900};font-weight:500;">${esc(a.name)}</td>
          <td class="txt-main row-bdr" style="padding:8px 4px;border-bottom:1px solid ${SLATE_200};font-size:14px;color:${SLATE_900};text-align:right;font-variant-numeric:tabular-nums;">${esc(a.samplePrice)}</td>
          <td class="row-bdr" style="padding:8px 4px;border-bottom:1px solid ${SLATE_200};font-size:14px;text-align:right;font-variant-numeric:tabular-nums;">
            <span style="color:${color};font-weight:600;">${esc(a.samplePct)}</span>
            <span class="txt-muted" style="color:${SLATE_500};font-size:12px;"> (${esc(a.sampleAbs)})</span>
          </td>
        </tr>`;
      })
      .join("");
    snapshotHtml =
      sectionHeading("Market Snapshot", topM()) +
      `<div class="txt-muted" style="font-size:12px;color:${SLATE_500};margin-bottom:10px;">Sample preview · Live edition verifies prior close to 9:30 ET open via yfinance</div>` +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
        <thead><tr>
          <th class="txt-muted th-bdr" style="text-align:left;padding:6px 4px;border-bottom:1px solid ${SLATE_300};font-size:11px;text-transform:uppercase;color:${SLATE_500};">Asset</th>
          <th class="txt-muted th-bdr" style="text-align:right;padding:6px 4px;border-bottom:1px solid ${SLATE_300};font-size:11px;text-transform:uppercase;color:${SLATE_500};">9:30 ET Open</th>
          <th class="txt-muted th-bdr" style="text-align:right;padding:6px 4px;border-bottom:1px solid ${SLATE_300};font-size:11px;text-transform:uppercase;color:${SLATE_500};">Close &rarr; Open</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  // 2. Price Changes
  let priceChangesHtml = "";
  if (secSet.has("price_changes") && (indexes.length > 0 || commodities.length > 0)) {
    const idxBlock =
      indexes.length > 0
        ? `<div class="aside-box" style="background:${SLATE_50};border-left:3px solid ${NAVY};padding:10px 14px;margin-bottom:14px;">
            <div class="accent-lbl" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:${NAVY};margin-bottom:4px;">${esc(indexes.map((i) => i.name).join(" · "))}</div>
            <div class="txt-body" style="font-size:14px;line-height:1.55;color:${SLATE_800};">Equities opened firmer as softer inflation data pulled Treasury yields lower and lifted large-cap tech and industrial shares.</div>
          </div>`
        : "";
    const commBlocks = commodities
      .map((c) => {
        const color = c.positive ? "#16a34a" : "#dc2626";
        return `<div class="row-bdr" style="padding:12px 0;border-bottom:1px solid ${SLATE_200};">
          <div class="txt-main" style="font-size:15px;font-weight:700;color:${SLATE_900};">${esc(c.name)}</div>
          <div style="font-size:13px;margin-top:2px;">
            <span style="color:${color};font-weight:700;">${esc(c.samplePct)}</span>
            <span class="txt-muted" style="color:${SLATE_500};font-size:12px;"> (${esc(c.sampleAbs)} · open ${esc(c.samplePrice)})</span>
          </div>
          ${inlineSparklineSvg(c.positive)}
          <div class="txt-body" style="font-size:14px;line-height:1.58;color:${SLATE_800};margin-top:4px;">In your daily edition, this 30-day chart and 2-sentence catalyst note are grounded strictly in verified overnight reporting.</div>
        </div>`;
      })
      .join("");
    priceChangesHtml = sectionHeading("Price Changes", topM()) + idxBlock + commBlocks;
  }

  // 3. Economic Events
  let econHtml = "";
  if (secSet.has("economic_events")) {
    const regionPref = profile.geography.global >= 0.45 ? "GLOBAL" : "US";
    econHtml =
      sectionHeading("Economic Events", topM()) +
      `<div class="row-bdr" style="padding:11px 0;border-bottom:1px solid ${SLATE_200};">
        <div class="link-blue" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:${BLUE};margin-bottom:3px;">${regionPref} <span class="txt-muted" style="color:${SLATE_500};font-weight:500;text-transform:none;">· Federal Reserve / Macro</span></div>
        <div class="txt-main" style="font-size:15px;font-weight:700;color:${SLATE_900};margin-bottom:4px;">Central bank policy &amp; inflation releases (filtered for high-signal prints)</div>
        <div class="txt-body" style="font-size:14px;line-height:1.58;color:${SLATE_800};margin-bottom:4px;">Only material data releases—Fed decisions, CPI/PCE, jobs, GDP, ECB/BOJ moves, and major tariffs—appear here. If nothing qualifies, this section is omitted cleanly.</div>
      </div>`;
  }

  // 4. Top Stories weighted according to user's topics (uses live stories when provided)
  let storiesHtml = "";
  if (secSet.has("stories")) {
    const liveStories = liveContent?.editionStories || [];
    if (liveStories.length > 0) {
      const storyCards = liveStories.map((story) => {
        const weightPct = Math.round(
          (profile.topics.find((t) => t.name.toLowerCase() === story.topic.toLowerCase())?.weight || 0) * 100
        );
        const weightLabel = weightPct > 0 ? ` (${weightPct}% weight)` : "";
        const titleHtml = story.link
          ? `<a class="txt-main" href="${esc(story.link)}" target="_blank" rel="noopener noreferrer" style="color:${SLATE_900};text-decoration:none;">${esc(story.title)}</a>`
          : esc(story.title);
        const analysisHtml = story.analysis
          ? `<div class="txt-sub blue-rule" style="font-size:14px;line-height:1.6;color:${SLATE_700};padding-left:11px;border-left:2px solid ${BLUE};">
              <strong class="txt-main" style="color:${SLATE_900};">Analysis:</strong> ${esc(story.analysis)}
            </div>`
          : `<div class="txt-muted" style="font-size:12px;color:${SLATE_500};">
              <a class="link-blue" href="${esc(story.link)}" target="_blank" rel="noopener noreferrer" style="color:${BLUE};text-decoration:none;font-weight:600;">Read full article at ${esc(story.source)} &rarr;</a>
            </div>`;

        return `<div class="row-bdr" style="padding:14px 0;border-bottom:1px solid ${SLATE_200};">
          <div class="link-blue" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:${BLUE};margin-bottom:4px;">
            ${esc(story.topic)}${weightLabel} <span class="txt-muted" style="color:${SLATE_500};font-weight:500;">· ${story.region} · ${esc(story.source)}</span>
          </div>
          <div class="txt-main" style="font-size:16px;font-weight:700;line-height:1.35;color:${SLATE_900};margin-bottom:6px;">${titleHtml}</div>
          <div class="txt-body" style="font-size:14px;line-height:1.6;color:${SLATE_800};margin-bottom:7px;">${esc(story.summary)}</div>
          ${analysisHtml}
        </div>`;
      });
      storiesHtml = sectionHeading("Top Stories", topM()) + storyCards.join("");
    } else {
      const maxStories = Math.min(profile.format.stories.max, Math.max(2, profile.topics.length));
      const allocatedTopics: string[] = [];
      const sortedTopics = [...profile.topics].sort((a, b) => b.weight - a.weight);
      for (const t of sortedTopics) {
        const slots = Math.max(1, Math.round(t.weight * maxStories));
        for (let i = 0; i < slots && allocatedTopics.length < maxStories; i++) {
          allocatedTopics.push(t.name);
        }
      }
      const storyCards = allocatedTopics.slice(0, maxStories).map((topicName, idx) => {
        const sample = SAMPLE_STORIES_BY_TOPIC[topicName] || {
          headline: `Major ${topicName} development tailored to your briefing`,
          summary: `Your live daily edition pulls vetted ${topicName} reporting, ranks it by your ${Math.round((profile.topics.find((t) => t.name === topicName)?.weight || 0.25) * 100)}% weighting, and strips out rumors and fluff.`,
          analysis: `Each story pairs a crisp 2-3 sentence factual summary with a 4-5 sentence analysis explaining why it happened, the underlying mechanism, and second-order knock-on effects—fact-checked against live source text.`,
          source: "Vetted Outlet",
          region: idx === allocatedTopics.length - 1 && profile.geography.global >= 0.25 ? "GLOBAL" : "US",
        };
        const weightPct = Math.round(
          (profile.topics.find((t) => t.name === topicName)?.weight || 0) * 100
        );
        return `<div class="row-bdr" style="padding:14px 0;border-bottom:1px solid ${SLATE_200};">
          <div class="link-blue" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:${BLUE};margin-bottom:4px;">
            ${esc(topicName)} (${weightPct}% weight) <span class="txt-muted" style="color:${SLATE_500};font-weight:500;">· ${sample.region} · ${esc(sample.source)}</span>
          </div>
          <div class="txt-main" style="font-size:16px;font-weight:700;line-height:1.35;color:${SLATE_900};margin-bottom:6px;">${esc(sample.headline)}</div>
          <div class="txt-body" style="font-size:14px;line-height:1.6;color:${SLATE_800};margin-bottom:7px;">${esc(sample.summary)}</div>
          <div class="txt-sub blue-rule" style="font-size:14px;line-height:1.6;color:${SLATE_700};padding-left:11px;border-left:2px solid ${BLUE};">
            <strong class="txt-main" style="color:${SLATE_900};">Analysis:</strong> ${esc(sample.analysis)}
          </div>
        </div>`;
      });
      storiesHtml = sectionHeading("Top Stories", topM()) + storyCards.join("");
    }
  }

  // 5. Stock of the Day
  let stockHtml = "";
  if (secSet.has("stock_of_the_day")) {
    const pref = (profile.stock_of_the_day.sector_preference || []).join(", ") || "your top sectors";
    stockHtml =
      sectionHeading("Stock of the Day", topM()) +
      `<div style="padding:6px 0 10px 0;">
        <div style="margin-bottom:4px;"><span class="txt-main" style="font-size:14px;font-weight:800;color:${SLATE_900};">Featured Mover</span> <span class="link-blue" style="color:${BLUE};font-weight:700;">(TICKER)</span> <span style="font-size:13px;font-weight:700;color:#16a34a;margin-left:4px;">+6.40%</span></div>
        <div class="txt-body" style="font-size:14px;line-height:1.6;color:${SLATE_800};">Highlights the biggest single-stock catalyst of the day with a verified 5-day price chart, leaning toward ${esc(pref)} when competing movers are comparable, plus up to ${profile.stock_of_the_day.other_movers_max} brief Other Notable Movers.</div>
      </div>`;
  }

  // 6. Sports
  let sportsHtml = "";
  const liveSports = (liveContent?.miscStories || []).filter((s) => s.category === "sports");
  if (secSet.has("sports") && (profile.sports.teams.length > 0 || profile.sports.include_team_sales)) {
    const teamsLabel = profile.sports.teams.join(", ");
    const liveSportsItems = liveSports
      .slice(0, 3)
      .map(
        (s) =>
          `<div class="row-bdr" style="padding:8px 0;border-bottom:1px solid ${SLATE_200};">
            <div class="accent-lbl" style="font-size:11px;font-weight:700;color:${NAVY};text-transform:uppercase;letter-spacing:0.05em;">${esc(s.topic)} · ${esc(s.source)}</div>
            <div style="font-size:14px;font-weight:700;margin-top:2px;"><a class="txt-main" href="${esc(s.link)}" target="_blank" rel="noopener noreferrer" style="color:${SLATE_900};text-decoration:none;">${esc(s.title)}</a></div>
          </div>`
      )
      .join("");
    sportsHtml =
      sectionHeading("Sports", topM()) +
      (liveSportsItems ||
        `<div style="padding:8px 0;">
          ${
            teamsLabel
              ? `<div class="accent-lbl" style="font-size:11px;font-weight:700;color:${NAVY};text-transform:uppercase;letter-spacing:0.05em;margin-bottom:4px;">Following: ${esc(teamsLabel)}</div>
                 <div class="txt-body" style="font-size:14px;line-height:1.6;color:${SLATE_800};">Includes major roster signings, trades, and coaching changes—plus ${profile.sports.include_game_recaps ? "concise prior-day box-score game recaps whenever your teams played yesterday." : "zero routine game clutter."}</div>`
              : ""
          }
          ${
            profile.sports.include_team_sales
              ? `<div class="txt-sub" style="font-size:13px;color:${SLATE_700};margin-top:6px;">Also tracking major NFL/NBA/MLB/NHL ownership &amp; team sales.</div>`
              : ""
          }
        </div>`);
  }

  // 7. Misc & Culture
  let miscHtml = "";
  const liveMisc = (liveContent?.miscStories || []).filter((s) => s.category === "misc");
  if (secSet.has("misc") && profile.misc_topics.length > 0) {
    const chips = profile.misc_topics.map((m) => m.name).join(" · ");
    const liveMiscItems = liveMisc
      .slice(0, 3)
      .map(
        (s) =>
          `<div class="row-bdr" style="padding:8px 0;border-bottom:1px solid ${SLATE_200};">
            <div class="link-blue" style="font-size:11px;font-weight:700;color:${BLUE};text-transform:uppercase;letter-spacing:0.05em;">${esc(s.topic)} · ${esc(s.source)}</div>
            <div style="font-size:14px;font-weight:700;margin-top:2px;"><a class="txt-main" href="${esc(s.link)}" target="_blank" rel="noopener noreferrer" style="color:${SLATE_900};text-decoration:none;">${esc(s.title)}</a></div>
          </div>`
      )
      .join("");
    miscHtml =
      sectionHeading("Culture & Interests", topM()) +
      (liveMiscItems ||
        `<div style="padding:8px 0;">
          <div class="link-blue" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:${BLUE};margin-bottom:4px;">${esc(chips)}</div>
          <div class="txt-body" style="font-size:14px;line-height:1.6;color:${SLATE_800};">Curated highlights on major releases, tours, box-office milestones, and notable developments across ${esc(chips)}—always filtered to skip clickbait and gossip.</div>
        </div>`);
  }

  // 8. More Stories For You (optional bonus links when live stories exist)
  let moreHtml = "";
  const extraStories = (liveContent?.moreStories || []).slice(0, 4);
  if (extraStories.length > 0) {
    const rows = extraStories
      .map(
        (s) =>
          `<div class="row-bdr" style="padding:8px 0;border-bottom:1px solid ${SLATE_200};">
            <span class="link-blue" style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:${BLUE};">${esc(s.topic)}</span>
            <span class="txt-muted" style="font-size:11px;color:${SLATE_500};"> · ${esc(s.source)}</span>
            <div style="font-size:13px;font-weight:600;margin-top:2px;line-height:1.4;">
              <a class="txt-main" href="${esc(s.link)}" target="_blank" rel="noopener noreferrer" style="color:${SLATE_900};text-decoration:none;">${esc(s.title)} &rarr;</a>
            </div>
            ${
              s.analysis
                ? `<div class="txt-sub" style="font-size:12px;line-height:1.5;color:${SLATE_700};margin-top:3px;"><strong class="txt-main" style="color:${SLATE_900};">Insight:</strong> ${esc(s.analysis)}</div>`
                : ""
            }
          </div>`
      )
      .join("");
    moreHtml = sectionHeading("More Stories For You", topM()) + rows;
  }

  const manageFooter = manageUrl
    ? ` · <a class="link-blue" href="${esc(manageUrl)}" style="color:${BLUE};text-decoration:none;font-weight:600;">Manage preferences or unsubscribe</a>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <title>${esc(title)} — Preview</title>
  <style>
    :root { color-scheme: light dark; }
    @media (prefers-color-scheme: dark) {
      body, .page-bg { background-color: #0b1120 !important; color: #f1f5f9 !important; }
      .card-bg { background-color: #111827 !important; border-color: #1f2937 !important; }
      .aside-box { background-color: #1e293b !important; border-left-color: #60a5fa !important; }
      .txt-main { color: #f8fafc !important; }
      .txt-body { color: #e2e8f0 !important; }
      .txt-sub { color: #cbd5e1 !important; }
      .txt-muted { color: #94a3b8 !important; }
      .sec-head { color: #60a5fa !important; border-bottom-color: #3b82f6 !important; }
      .accent-lbl { color: #93c5fd !important; }
      .link-blue { color: #60a5fa !important; }
      .row-bdr { border-bottom-color: #1f2937 !important; }
      .th-bdr { border-bottom-color: #334155 !important; }
      .blue-rule { border-left-color: #60a5fa !important; }
    }
  </style>
</head>
<body class="page-bg" style="margin:0;padding:0;background-color:${BG_PAGE};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${SLATE_900};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="page-bg" style="background-color:${BG_PAGE};padding:16px 8px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="card-bg" style="max-width:640px;background-color:${WHITE};border:1px solid ${SLATE_200};">
          <tr>
            <td class="row-bdr" style="padding:22px 24px 16px 24px;border-bottom:1px solid ${SLATE_200};">
              <div class="accent-lbl" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:${NAVY};">${esc(title)}</div>
              <div class="txt-main" style="font-size:22px;font-weight:800;color:${SLATE_900};margin-top:4px;">${esc(dateLabel)}</div>
              <div class="txt-muted" style="font-size:12px;color:${SLATE_500};margin-top:4px;">Prepared for ${esc(readerName)} · ~${profile.format.target_read_minutes} min read · ${Math.round(profile.geography.us * 100)}% US / ${Math.round(profile.geography.global * 100)}% Global</div>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 24px 26px 24px;">
              ${snapshotHtml}
              ${priceChangesHtml}
              ${econHtml}
              ${storiesHtml}
              ${stockHtml}
              ${sportsHtml}
              ${miscHtml}
              ${moreHtml}
              <div class="txt-muted row-bdr" style="margin-top:26px;padding-top:12px;border-top:1px solid ${SLATE_200};font-size:11px;color:${SLATE_500};">
                Delivered ${profile.delivery.weekdays_only ? "on US trading days" : "daily"} at ${esc(profile.delivery.time_et)} ET.${manageFooter}
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderWelcomeEmailHtml(
  profile: NewsletterProfile,
  manageUrl: string
): string {
  const topicRows = profile.topics
    .map(
      (t) =>
        `<tr>
          <td style="padding:7px 0;border-bottom:1px solid ${SLATE_200};font-size:14px;color:${SLATE_900};font-weight:600;">${esc(t.name)}</td>
          <td style="padding:7px 0;border-bottom:1px solid ${SLATE_200};font-size:14px;color:${BLUE};text-align:right;font-weight:700;">${Math.round(t.weight * 100)}%</td>
        </tr>`
    )
    .join("");

  const marketLabels = [...profile.markets.indexes, ...profile.markets.commodities]
    .map((id) => MARKET_ASSETS.find((a) => a.id === id)?.name || id)
    .join(", ");

  const miscLabels = [
    ...profile.sports.teams.map((t) => `${t} (Sports)`),
    ...profile.misc_topics.map((m) => m.name),
  ].join(", ");

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1.0" /></head>
<body style="margin:0;padding:0;background-color:${BG_PAGE};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${SLATE_900};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${BG_PAGE};padding:20px 8px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:${WHITE};border:1px solid ${SLATE_200};">
        <tr><td style="padding:24px 24px 16px 24px;border-bottom:1px solid ${SLATE_200};">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:${NAVY};">${esc(profile.newsletter_title)}</div>
          <div style="font-size:22px;font-weight:800;color:${SLATE_900};margin-top:4px;">Your daily briefing is live, ${esc(profile.user.name)}.</div>
        </td></tr>
        <tr><td style="padding:20px 24px 26px 24px;">
          <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:${SLATE_800};">
            We've saved your personalized editorial profile. Starting on the next scheduled edition (${profile.delivery.weekdays_only ? "US trading days" : "daily"} around ${esc(profile.delivery.time_et)} ET), your custom newsletter will arrive right here in your inbox.
          </p>
          ${sectionHeading("Your Topic Weightings", 16)}
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:14px;">
            <tbody>${topicRows}</tbody>
          </table>
          <div style="font-size:13px;line-height:1.6;color:${SLATE_700};background:${SLATE_50};border-left:3px solid ${NAVY};padding:12px 14px;margin-bottom:18px;">
            <div><strong>Geography:</strong> ${Math.round(profile.geography.us * 100)}% Domestic (US) / ${Math.round(profile.geography.global * 100)}% International</div>
            ${marketLabels ? `<div><strong>Tracked Markets &amp; Commodities:</strong> ${esc(marketLabels)}</div>` : ""}
            ${miscLabels ? `<div><strong>Sports &amp; Culture:</strong> ${esc(miscLabels)}</div>` : ""}
            <div><strong>Target Length:</strong> ~${profile.format.target_read_minutes} min read (${profile.format.stories.max} top stories)</div>
          </div>
          <a href="${esc(manageUrl)}" style="display:inline-block;background-color:${NAVY};color:${WHITE};text-decoration:none;font-size:14px;font-weight:600;padding:11px 18px;border-radius:6px;">
            Manage Preferences &amp; Past Issues &rarr;
          </a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
