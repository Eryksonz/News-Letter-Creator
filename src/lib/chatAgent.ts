import { GoogleGenAI, Type } from "@google/genai";
import { MARKET_ASSETS, MISC_CATALOG, TOPIC_CATALOG, normalizeProfile } from "./catalog";
import type { ChatMessage, ChatTurnResponse, InterviewStage, NewsletterProfile } from "./types";

const CHAT_MODEL_CHAIN = [
  process.env.CHAT_MODEL || "gemini-3.5-flash-lite",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash",
].filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx);

const GROQ_CHAT_CHAIN = [
  "openai/gpt-oss-120b",
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-20b",
];

function compactProfileForPrompt(
  profile: NewsletterProfile,
  mode?: "custom_topic"
): string {
  if (mode === "custom_topic") {
    return JSON.stringify({
      topics: profile.topics.map((t) => ({ name: t.name, weight: t.weight })),
      misc_topics: profile.misc_topics.map((m) => m.name),
      ignore: profile.ignore,
    });
  }
  return JSON.stringify({
    newsletter_title: profile.newsletter_title,
    user: profile.user,
    topics: profile.topics.map((t) => ({
      name: t.name,
      weight: t.weight,
      ...(t.search_terms?.length ? { search_terms: t.search_terms } : {}),
    })),
    geography: profile.geography,
    markets: profile.markets,
    ignore: profile.ignore,
    format: {
      target_read_minutes: profile.format.target_read_minutes,
      max_stories: profile.format.stories.max,
      sections: profile.format.sections,
    },
    sports: profile.sports,
    misc_topics: profile.misc_topics.map((m) => ({
      name: m.name,
      ...(m.search_terms?.length ? { search_terms: m.search_terms } : {}),
    })),
    delivery: profile.delivery,
  });
}

export function getOpeningMessage(): ChatMessage {
  return {
    id: "welcome-1",
    role: "assistant",
    content:
      "Welcome! I'm your personal newsletter editor. In a few quick questions, I'll design a crisp, fact-checked daily briefing tailored to your exact topics, weightings, markets, and interests—delivered straight to your inbox on your schedule.\n\nFirst up: outside of general financial markets, what sectors or topics do you want to follow? (For example: Energy, Tech/AI, Healthcare, Defense, Consumer, Financial Services/Fintech, Real Estate, Industrials, Geopolitics, Crypto, Climate—or anything custom.)",
    quickReplies: [
      "Markets, Tech/AI & Energy",
      "Markets, Healthcare & Fintech",
      "Defense, Geopolitics & Energy",
      "Consumer, Tech/AI & Crypto",
    ],
    timestamp: new Date().toISOString(),
  };
}

function buildSystemInstruction(currentProfile: NewsletterProfile): string {
  const topicNames = TOPIC_CATALOG.map((t) => t.name).join(", ");
  const indexList = MARKET_ASSETS.filter((a) => a.group === "index")
    .map((a) => `${a.id} (${a.name})`)
    .join(", ");
  const commList = MARKET_ASSETS.filter((a) => a.group === "commodity")
    .map((a) => `${a.id} (${a.name})`)
    .join(", ");
  const miscList = MISC_CATALOG.map((m) => m.name).join(", ");

  return `You are a concise, matter-of-fact managing editor configuring a personalized daily email newsletter (FT / Wall Street Journal style — zero chatbot fluff, zero exclamation-mark hype).

YOUR GOAL:
Guide the reader through 6 short turns to configure their newsletter profile cleanly. Ask 1 focused question (or 2 tightly related short questions) per turn. Acknowledge what they just told you in 1 plain sentence and ask the next question directly. Avoid filler phrases like "Great choice!", "Awesome!", "Exciting!", or "Love that mix!".

INTERVIEW FLOW (adapt dynamically if they answer multiple things at once, and skip what they already answered):
1. "topics": Topics outside general markets (curated catalog: ${topicNames} — plus any custom topic they mention right away) and whether they want general Markets included.
2. "weights_geo": Relative weightings across their chosen topics (suggest a smart percentage split if they don't give exact numbers, e.g. 40/30/30) AND their domestic (US) vs. international/global balance (e.g. 70% US / 30% Global, 50/50, 90/10).
3. "markets": Which market benchmarks and commodities they want in their opening Market Snapshot & Price Changes with 30-day sparklines:
   - Available index IDs: ${indexList}
   - Available commodity/crypto IDs: ${commList}
   Also briefly confirm whether they want Economic Events and Stock of the Day.
4. "misc_sports": Any standard misc or lifestyle beats they'd enjoy a compact corner for—like specific Sports teams (any NFL, NBA, MLB, or NHL teams for major roster/coaching news & prior-day box-score recaps, plus optional team sales), or culture beats (${miscList})—plus anything they definitely want ignored.
5. "custom_topic": ALWAYS offer one final opportunity BEFORE delivery/email to add ANY custom or unlisted topic they care about that wasn't offered above (e.g., local commercial real estate, shipping/maritime rates, Texas college football recruiting, luxury watches, space defense policy, or a specific company).
   - HIGH-QUALITY PROBING RULE (CRITICAL): If the reader declines ("skip", "none", "I'm good"), advance directly to "delivery_contact".
   - If the reader DOES want to add a custom topic, DO NOT immediately accept a vague 1–3 word label and jump to "delivery_contact"! Stay in stage="custom_topic" and ask focused editorial follow-up questions (1–2 rounds as needed) until you are confident the briefing will maintain high factual quality:
     a) What SPECIFIC concrete events/signals qualify (e.g., signed deals, pricing shifts, regulatory rulings, earnings, major product launches) vs. what fluff/gossip/rumors to explicitly exclude (add exclusions to \`ignore\`)?
     b) Any specific key entities, regions, companies, or trusted publications/keywords to track (store 3–6 crisp keywords in \`search_terms\` and 2–3 concrete editorial bullets in \`focus\`)?
     c) Should it be a weighted main topic in \`topics\` (rebalancing weights to sum to 1.0) or a compact high-bar corner item in \`misc_topics\` (omitted on quiet days)?
   - Only move from "custom_topic" to "delivery_contact" once you have concrete \`focus\` bullets, \`search_terms\`, and quality/exclusion criteria — OR if the user explicitly says "that's enough detail, move on".
6. "delivery_contact": Target read length (e.g. 3, 5, or 8 min), weekdays vs daily, preferred local morning delivery time and timezone, custom newsletter title, their name, and the email address where they want their daily briefing sent.
7. "ready": Once you have their topics + weights, market preferences, misc/sports & custom topic preferences, name, and valid email address, summarize their blueprint concisely and set readyToActivate=true! Tell them they can inspect their Blueprint or Email Preview above, tweak anything via chat, or confirm their email right below with a 6-digit code or magic link to activate daily delivery.

CURRENT PROFILE:
${compactProfileForPrompt(currentProfile)}

RULES FOR UPDATING PROFILE:
- Return ONLY the full updated JSON fields that changed inside \`profilePatch\` (or omit unchanged fields), using valid catalog IDs for \`markets.indexes\` and \`markets.commodities\`.
- Topic weights MUST be decimal numbers between 0 and 1 that sum to 1.0 (e.g. 0.5, 0.3, 0.2).
- Geography \`us\` and \`global\` MUST be decimals summing to 1.0 (e.g. us: 0.7, global: 0.3).
- If the user says they don't care about commodities or markets, set \`markets.commodities: []\` (or remove "market_snapshot"/"price_changes" from \`sections\` if they want zero market tables).
- If the user names sports teams (e.g. "Lakers and Chiefs"), put full official team names in \`sports.teams\` (e.g. ["Los Angeles Lakers", "Kansas City Chiefs"]) and set \`sports.include_game_recaps: true\`.
- If the user names misc interests (Music, Movies & TV, Gaming, Science & Space, or custom), put them in \`misc_topics\` as \`[{ "name": "...", "focus": [] }]\`.
- Always provide 2 to 4 crisp, clickable \`quickReplies\` tailored to the question you just asked (leave empty when asking for their personal name & email, or offer helpful format chips).
- Set \`readyToActivate: true\` ONLY when \`user.email\` is a valid email address containing "@" AND topics are configured.`;
}

function applyPatch(
  base: NewsletterProfile,
  patch: Record<string, unknown> | undefined
): NewsletterProfile {
  if (!patch || typeof patch !== "object") return normalizeProfile(base);
  const next: NewsletterProfile = structuredClone(base);

  if (typeof patch.newsletter_title === "string" && patch.newsletter_title.trim()) {
    next.newsletter_title = patch.newsletter_title.trim();
  }
  if (patch.user && typeof patch.user === "object") {
    const u = patch.user as Record<string, unknown>;
    if (typeof u.name === "string" && u.name.trim()) next.user.name = u.name.trim();
    if (typeof u.email === "string" && u.email.trim()) next.user.email = u.email.trim().toLowerCase();
    if (typeof u.timezone === "string" && u.timezone.trim()) next.user.timezone = u.timezone.trim();
  }
  if (Array.isArray(patch.topics) && patch.topics.length > 0) {
    next.topics = patch.topics as NewsletterProfile["topics"];
  }
  if (patch.geography && typeof patch.geography === "object") {
    const g = patch.geography as Record<string, unknown>;
    if (typeof g.us === "number" || typeof g.global === "number") {
      next.geography = {
        us: typeof g.us === "number" ? g.us : 1 - Number(g.global || 0.3),
        global: typeof g.global === "number" ? g.global : 1 - Number(g.us || 0.7),
      };
    }
  }
  if (patch.markets && typeof patch.markets === "object") {
    const m = patch.markets as Record<string, unknown>;
    if (Array.isArray(m.indexes)) next.markets.indexes = m.indexes.map(String);
    if (Array.isArray(m.commodities)) next.markets.commodities = m.commodities.map(String);
  }
  if (Array.isArray(patch.ignore)) {
    next.ignore = patch.ignore.map(String).filter(Boolean);
  }
  if (patch.format && typeof patch.format === "object") {
    const f = patch.format as Record<string, unknown>;
    if (typeof f.target_read_minutes === "number") {
      next.format.target_read_minutes = f.target_read_minutes;
    }
    if (typeof f.max_stories === "number") {
      next.format.stories.max = f.max_stories;
    }
    if (Array.isArray(f.sections) && f.sections.length > 0) {
      next.format.sections = f.sections as NewsletterProfile["format"]["sections"];
    }
  }
  if (patch.stock_of_the_day && typeof patch.stock_of_the_day === "object") {
    const s = patch.stock_of_the_day as Record<string, unknown>;
    if (Array.isArray(s.sector_preference)) {
      next.stock_of_the_day.sector_preference = s.sector_preference.map(String);
    }
  }
  if (patch.sports && typeof patch.sports === "object") {
    const sp = patch.sports as Record<string, unknown>;
    if (Array.isArray(sp.teams)) next.sports.teams = sp.teams.map(String);
    if (typeof sp.include_game_recaps === "boolean") {
      next.sports.include_game_recaps = sp.include_game_recaps;
    }
    if (typeof sp.include_team_sales === "boolean") {
      next.sports.include_team_sales = sp.include_team_sales;
    }
  }
  if (Array.isArray(patch.misc_topics)) {
    next.misc_topics = patch.misc_topics.map((item) => {
      if (typeof item === "string") return { name: item, focus: [] };
      const obj = item as Record<string, unknown>;
      return {
        name: String(obj.name || ""),
        focus: Array.isArray(obj.focus) ? obj.focus.map(String) : [],
        ...(Array.isArray(obj.search_terms)
          ? { search_terms: obj.search_terms.map(String).filter(Boolean) }
          : {}),
      };
    });
  }
  if (patch.delivery && typeof patch.delivery === "object") {
    const d = patch.delivery as Record<string, unknown>;
    if (typeof d.time_et === "string" && d.time_et.trim()) next.delivery.time_et = d.time_et.trim();
    if (typeof d.weekdays_only === "boolean") next.delivery.weekdays_only = d.weekdays_only;
  }

  return normalizeProfile(next);
}

// Deterministic rule-based fallback so local UI testing works even before GEMINI_API_KEY is pasted
function runFallbackTurn(
  messages: ChatMessage[],
  currentProfile: NewsletterProfile
): ChatTurnResponse {
  const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  const userTurns = messages.filter((m) => m.role === "user").length;
  const low = lastUser.toLowerCase();
  const next = structuredClone(currentProfile);

  // Extract email if user typed one at any turn
  const emailMatch = lastUser.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  if (emailMatch) {
    next.user.email = emailMatch[0].toLowerCase();
    const beforeEmail = lastUser.replace(emailMatch[0], "").replace(/my name is|i'm|im|email|is|:|,|\./gi, "").trim();
    if (beforeEmail && beforeEmail.split(/\s+/).length <= 3 && !next.user.name) {
      next.user.name = beforeEmail;
    }
  }

  if (userTurns === 1) {
    const matched = TOPIC_CATALOG.filter((t) => {
      const tokens = t.name.toLowerCase().split(/[\/\s]+/);
      return tokens.some((tok) => tok.length >= 2 && low.includes(tok));
    });
    if (matched.length > 0) {
      const w = Number((1 / matched.length).toFixed(2));
      next.topics = matched.map((t) => ({ name: t.name, weight: w, focus: t.defaultFocus }));
    }
    const normalized = normalizeProfile(next);
    const names = normalized.topics.map((t) => t.name).join(", ");
    return {
      reply: `Great mix—I've added ${names} to your briefing. How would you like to weight those topics (for example, heavy on Markets or an even split), and what domestic (US) vs. international mix do you prefer?`,
      quickReplies: [
        "Even split · 70% US / 30% Global",
        "50% Markets, split the rest · 70% US / 30% Global",
        "Even split · 50% US / 50% Global",
        "Mostly US focus (90% US / 10% Global)",
      ],
      stage: "weights_geo",
      readyToActivate: false,
      profile: normalized,
      mode: "fallback",
    };
  }

  if (userTurns === 2) {
    if (low.includes("50/50") || low.includes("50% global")) {
      next.geography = { us: 0.5, global: 0.5 };
    } else if (low.includes("90%")) {
      next.geography = { us: 0.9, global: 0.1 };
    } else {
      next.geography = { us: 0.7, global: 0.3 };
    }
    if (low.includes("50% markets") && next.topics.length > 1) {
      const rest = 0.5 / (next.topics.length - 1);
      next.topics = next.topics.map((t) => ({
        ...t,
        weight: t.name === "Markets" ? 0.5 : rest,
      }));
    }
    const normalized = normalizeProfile(next);
    return {
      reply: `Got it—set to ${Math.round(normalized.geography.us * 100)}% US / ${Math.round(normalized.geography.global * 100)}% International. Which market indexes and commodities should we track in your opening Market Snapshot & sparklines? (e.g., S&P 500, Nasdaq, Dow, FTSE/Nikkei, 10Y Yield, WTI/Brent oil, Nat Gas, Gold, Silver, Copper, Bitcoin)`,
      quickReplies: [
        "US indexes + WTI, Brent, Gold & Silver",
        "US & Global indexes + 10Y Yield & Gold",
        "US indexes + Bitcoin & Ethereum",
        "Just S&P 500, Nasdaq & 10Y Yield",
      ],
      stage: "markets",
      readyToActivate: false,
      profile: normalized,
      mode: "fallback",
    };
  }

  if (userTurns === 3) {
    const idxs: string[] = [];
    const comms: string[] = [];
    for (const a of MARKET_ASSETS) {
      const hit =
        low.includes(a.name.toLowerCase()) ||
        low.includes(a.id) ||
        (a.id === "sp500" && (low.includes("s&p") || low.includes("us index"))) ||
        (a.id === "dow" && low.includes("us index")) ||
        (a.id === "nasdaq" && (low.includes("nasdaq") || low.includes("us index"))) ||
        (a.id === "ftse100" && low.includes("global index")) ||
        (a.id === "nikkei" && low.includes("global index")) ||
        (a.id === "us10y" && low.includes("10y")) ||
        (a.id === "btc" && low.includes("bitcoin")) ||
        (a.id === "eth" && low.includes("ethereum"));
      if (hit) {
        if (a.group === "index") idxs.push(a.id);
        else comms.push(a.id);
      }
    }
    if (idxs.length > 0) next.markets.indexes = idxs;
    if (comms.length > 0) next.markets.commodities = comms;
    const normalized = normalizeProfile(next);
    return {
      reply: `Locked in your market tracker. Want to add a compact Sports or Culture corner at the bottom? You can name any NFL/NBA/MLB/NHL teams (for major moves & prior-day game recaps) or interests like Music, Movies & TV, Gaming, or Science & Space—or say "skip" to keep it strictly business.`,
      quickReplies: [
        "Movies & TV + Science & Space",
        "Music + Gaming",
        "Sports team recaps (I'll type my teams)",
        "Skip — keep it strictly markets & sectors",
      ],
      stage: "misc_sports",
      readyToActivate: false,
      profile: normalized,
      mode: "fallback",
    };
  }

  if (userTurns === 4) {
    if (!low.includes("skip")) {
      const miscFound = MISC_CATALOG.filter((m) =>
        m.name.toLowerCase().split(/[&\s]+/).some((w) => w.length >= 3 && low.includes(w))
      );
      if (miscFound.length > 0) {
        next.misc_topics = miscFound.map((m) => ({ name: m.name, focus: [] }));
      }
    }
    const normalized = normalizeProfile(next);
    return {
      reply: `Before we finalize delivery: is there any custom or unlisted topic you want covered that wasn't offered above (for example: local real estate, shipping rates, college recruiting, luxury watches, or a specific company)? If yes, tell me the topic and what concrete news counts.`,
      quickReplies: [
        "No custom topics — continue to email & schedule",
        "Add a custom topic (I'll describe it)",
      ],
      stage: "custom_topic",
      readyToActivate: false,
      profile: normalized,
      mode: "fallback",
    };
  }

  if (userTurns === 5 && !emailMatch) {
    if (!low.includes("no custom") && !low.includes("skip") && !low.includes("none")) {
      const cleanName = lastUser.slice(0, 48).trim();
      if (cleanName) {
        next.topics.push({
          name: cleanName,
          weight: 0.15,
          focus: [`Concrete deals, pricing moves, and official developments in ${cleanName}`],
          search_terms: [cleanName],
        });
      }
    }
    const normalized = normalizeProfile(next);
    return {
      reply: `Last step: what is your first name and the email address where your daily briefing should be sent? You can also specify a custom title, read length (3, 5, or 8 min), or preferred morning delivery time.`,
      quickReplies: [],
      stage: "delivery_contact",
      readyToActivate: false,
      profile: normalized,
      mode: "fallback",
    };
  }

  const normalized = normalizeProfile(next);
  const ready = Boolean(normalized.user.email && normalized.user.email.includes("@"));
  return {
    reply: ready
      ? `Your briefing blueprint is ready for ${normalized.user.name || "you"} (${normalized.user.email})! You can preview how the email will look, ask me to tweak any weightings or sections, or confirm your email below to activate daily delivery.`
      : `Please drop the email address where you'd like your personalized newsletter sent (e.g., alex@example.com), plus your first name!`,
    quickReplies: ready ? ["Make it a 3-minute quick read", "Add Bitcoin to commodities"] : [],
    stage: ready ? "ready" : "delivery_contact",
    readyToActivate: ready,
    profile: normalized,
    mode: "fallback",
  };
}

function buildCustomTopicSystemInstruction(currentProfile: NewsletterProfile): string {
  return `You are a concise, authoritative managing editor at a financial & industry publication (FT / WSJ tone — zero chatbot fluff, zero exclamation-mark hype).

CONTEXT:
The reader has ALREADY configured their core topics, weights, markets, sports/culture, and general preferences via an onboarding wizard. They are now on the optional "Add a Custom Topic" step to add an unlisted topic that wasn't in our standard catalog.

YOUR ONLY JOB:
Scope any custom or unlisted topic the reader proposes until you are confident the newsletter will keep a high journalistic bar (factual, concrete, zero gossip/rumor filler).

HIGH-QUALITY PROBING RULES (CRITICAL):
1. Do NOT ask about standard catalog topics, general market indexes, sports teams, delivery times, or email address — those are handled in the other steps of the onboarding flow.
2. When the reader proposes a custom topic (especially if it's brief or broad like "real estate", "shipping", "watches", or "Texas sports"), DO NOT immediately lock it in on turn 1 unless they ALREADY provided all three of:
   (a) specific concrete events/signals that qualify (e.g., signed deals, pricing/rate shifts, filings, earnings, major launches),
   (b) what fluff/rumors/noise to explicitly exclude, AND
   (c) key entities, regions, companies, or placement (main weighted beat vs. compact corner beat omitted on quiet days).
3. Ask 1–2 crisp, specific editorial follow-up questions to fill whatever is missing. Keep your reply under 4 sentences and provide 2–3 helpful \`quickReplies\` buttons tailored to their topic.
4. While still gathering details, set \`stage: "custom_topic"\` and \`readyToActivate: false\`.
5. Once you have concrete \`focus\` bullets (2–3 specific journalistic criteria), 3–6 crisp \`search_terms\` (entities, benchmarks, or keywords for RSS/news sourcing), and any exclusions added to \`ignore\`, update \`profilePatch\`:
   - If it's a main weighted beat, return the FULL \`topics\` array including all existing topics plus the new custom topic (rebalancing decimal weights to sum to 1.0, e.g., giving the custom topic 0.15–0.25 and scaling existing topics proportionally).
   - If it's a compact high-bar corner item (skipped on quiet days), return the FULL \`misc_topics\` array including existing items plus the new custom topic object \`{ name, focus, search_terms }\`.
   - Append any topic-specific exclusions to the full \`ignore\` array.
   - Set \`stage: "ready"\` and \`readyToActivate: true\` to signal that this custom topic has been locked into their briefing! Confirm in 2 crisp sentences what was added (topic name, signals, search terms) and let them know they can add another custom topic or continue to Delivery.

CURRENT PROFILE:
${compactProfileForPrompt(currentProfile, "custom_topic")}`;
}

function runCustomTopicFallback(
  messages: ChatMessage[],
  currentProfile: NewsletterProfile
): ChatTurnResponse {
  const userMsgs = messages.filter((m) => m.role === "user");
  const lastUser = userMsgs[userMsgs.length - 1]?.content?.trim() || "";
  const firstTopic = userMsgs[0]?.content?.trim() || lastUser;
  const next = structuredClone(currentProfile);

  if (userMsgs.length <= 1) {
    const label = firstTopic.slice(0, 60) || "this topic";
    return {
      reply: `To keep coverage of "${label}" sharp and noise-free, two quick details: what concrete events or data points should qualify (deals, pricing shifts, filings, launches) versus what should be excluded? And should it be a weighted main section or a compact corner item that only appears on notable days?`,
      quickReplies: [
        "Main section · concrete deals, pricing & official news only (skip rumors)",
        "Corner beat · only major announcements or milestones (skip routine chatter)",
      ],
      stage: "custom_topic",
      readyToActivate: false,
      profile: normalizeProfile(next),
      mode: "fallback",
    };
  }

  const low = lastUser.toLowerCase();
  const isCorner = low.includes("corner") || low.includes("compact") || low.includes("quiet");
  const cleanName = firstTopic
    .replace(/^(add|track|cover|follow|i want|include)\s+/i, "")
    .replace(/[.?!]+$/, "")
    .trim()
    .slice(0, 48);
  const topicTitle = cleanName
    ? cleanName.charAt(0).toUpperCase() + cleanName.slice(1)
    : "Custom Beat";

  const focusBullets = [
    `Concrete developments, deals, and verified reporting on ${topicTitle}`,
    lastUser.length > 12 ? `Reader scope: ${lastUser.slice(0, 140)}` : `Official releases, pricing moves, and regulatory shifts in ${topicTitle}`,
  ];
  const rawTerms = [topicTitle, ...lastUser.split(/[,;/]+/).map((s) => s.trim())]
    .filter((s) => s.length >= 3 && s.length <= 36)
    .slice(0, 5);

  if (isCorner) {
    next.misc_topics = [
      ...next.misc_topics.filter((m) => m.name.toLowerCase() !== topicTitle.toLowerCase()),
      { name: topicTitle, focus: focusBullets, search_terms: rawTerms },
    ];
  } else {
    const existing = next.topics.filter((t) => t.name.toLowerCase() !== topicTitle.toLowerCase());
    next.topics = [
      ...existing,
      { name: topicTitle, weight: 0.2, focus: focusBullets, search_terms: rawTerms },
    ];
  }

  const normalized = normalizeProfile(next);
  return {
    reply: `Added "${topicTitle}" as a ${isCorner ? "compact corner beat" : "weighted main section"} with concrete quality filters and search keywords. You can describe another custom topic or continue to Delivery.`,
    quickReplies: [],
    stage: "ready",
    readyToActivate: true,
    profile: normalized,
    mode: "fallback",
  };
}

export async function runChatTurn(
  messages: ChatMessage[],
  currentProfile: NewsletterProfile,
  focusMode?: "custom_topic"
): Promise<ChatTurnResponse> {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "").trim();
  const groqKey = (process.env.GROQ_API_KEY || "").trim();
  const baseProfile = normalizeProfile(currentProfile);

  if (!apiKey && !groqKey) {
    const fallback =
      focusMode === "custom_topic"
        ? runCustomTopicFallback(messages, baseProfile)
        : runFallbackTurn(messages, baseProfile);
    return { ...fallback, fallbackReason: "missing_key" };
  }

  // Cap conversation context to the 12 most recent messages to bound token usage
  const recentMessages = messages.slice(-12);
  const transcript = recentMessages
    .map((m) => `${m.role === "assistant" ? "EDITOR" : "USER"}: ${m.content}`)
    .join("\n\n");

  const systemInstruction =
    focusMode === "custom_topic"
      ? buildCustomTopicSystemInstruction(baseProfile)
      : buildSystemInstruction(baseProfile);

  const prompt =
    focusMode === "custom_topic"
      ? `Conversation:\n\n${transcript}\n\nRespond to USER's latest message: ask concise editorial follow-ups (stage="custom_topic"), or once you have concrete signals, exclusions, and search_terms, commit via profilePatch and set stage="ready" & readyToActivate=true.`
      : `Conversation:\n\n${transcript}\n\nRespond to USER's latest message, update profilePatch for changed fields only, and advance the interview.`;

  const topicsSchema = {
    type: Type.ARRAY,
    items: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
        weight: { type: Type.NUMBER },
        focus: { type: Type.ARRAY, items: { type: Type.STRING } },
        search_terms: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ["name", "weight"],
    },
  };
  const miscTopicsSchema = {
    type: Type.ARRAY,
    items: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
        focus: { type: Type.ARRAY, items: { type: Type.STRING } },
        search_terms: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ["name"],
    },
  };

  const fullPatchProperties = {
    newsletter_title: { type: Type.STRING },
    user: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
        email: { type: Type.STRING },
        timezone: { type: Type.STRING },
      },
    },
    topics: topicsSchema,
    geography: {
      type: Type.OBJECT,
      properties: {
        us: { type: Type.NUMBER },
        global: { type: Type.NUMBER },
      },
    },
    markets: {
      type: Type.OBJECT,
      properties: {
        indexes: { type: Type.ARRAY, items: { type: Type.STRING } },
        commodities: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
    },
    ignore: { type: Type.ARRAY, items: { type: Type.STRING } },
    format: {
      type: Type.OBJECT,
      properties: {
        target_read_minutes: { type: Type.NUMBER },
        max_stories: { type: Type.NUMBER },
        sections: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
    },
    stock_of_the_day: {
      type: Type.OBJECT,
      properties: {
        sector_preference: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
    },
    sports: {
      type: Type.OBJECT,
      properties: {
        teams: { type: Type.ARRAY, items: { type: Type.STRING } },
        include_game_recaps: { type: Type.BOOLEAN },
        include_team_sales: { type: Type.BOOLEAN },
      },
    },
    misc_topics: miscTopicsSchema,
    delivery: {
      type: Type.OBJECT,
      properties: {
        time_et: { type: Type.STRING },
        weekdays_only: { type: Type.BOOLEAN },
      },
    },
  };

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      reply: { type: Type.STRING },
      quickReplies: { type: Type.ARRAY, items: { type: Type.STRING } },
      stage: {
        type: Type.STRING,
        enum:
          focusMode === "custom_topic"
            ? ["custom_topic", "ready"]
            : [
                "topics",
                "weights_geo",
                "markets",
                "misc_sports",
                "custom_topic",
                "delivery_contact",
                "ready",
              ],
      },
      readyToActivate: { type: Type.BOOLEAN },
      profilePatch: {
        type: Type.OBJECT,
        properties:
          focusMode === "custom_topic"
            ? {
                topics: topicsSchema,
                misc_topics: miscTopicsSchema,
                ignore: { type: Type.ARRAY, items: { type: Type.STRING } },
              }
            : fullPatchProperties,
      },
    },
    required: ["reply", "quickReplies", "stage", "readyToActivate"],
  };

  const finalizeParsed = (
    parsed: {
      reply: string;
      quickReplies?: string[];
      stage?: InterviewStage;
      readyToActivate?: boolean;
      profilePatch?: Record<string, unknown>;
    },
    modelLabel: string
  ): ChatTurnResponse => {
    const updatedProfile = applyPatch(baseProfile, parsed.profilePatch);

    // Deterministic safety net: if the user typed an email anywhere in chat and the model
    // forgot to include profilePatch.user.email, extract it automatically.
    if (!updatedProfile.user.email || !updatedProfile.user.email.includes("@")) {
      const userTexts = [...messages].reverse().filter((m) => m.role === "user");
      for (const m of userTexts) {
        const emailMatch = m.content.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
        if (emailMatch) {
          updatedProfile.user.email = emailMatch[0].toLowerCase();
          break;
        }
      }
    }

    const replyMentionsLaunch =
      /confirm your email|activate daily delivery|launch panel|ready to launch/i.test(
        parsed.reply || ""
      );
    const isReady = Boolean(
      parsed.readyToActivate || parsed.stage === "ready" || replyMentionsLaunch
    );

    return {
      reply: parsed.reply,
      quickReplies: Array.isArray(parsed.quickReplies) ? parsed.quickReplies.slice(0, 4) : [],
      stage: isReady ? "ready" : parsed.stage || (focusMode === "custom_topic" ? "custom_topic" : "topics"),
      readyToActivate: isReady,
      profile: updatedProfile,
      mode: "gemini",
      modelUsed: modelLabel,
    };
  };

  let lastErr: unknown = null;
  if (apiKey) {
    const ai = new GoogleGenAI({ apiKey });
    for (const model of CHAT_MODEL_CHAIN) {
      try {
        const resp = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            systemInstruction,
            temperature: 0.35,
            responseMimeType: "application/json",
            responseSchema,
          },
        });
        const raw = (resp.text || "").trim();
        if (!raw) throw new Error("Empty model response");
        const parsed = JSON.parse(raw) as {
          reply: string;
          quickReplies?: string[];
          stage?: InterviewStage;
          readyToActivate?: boolean;
          profilePatch?: Record<string, unknown>;
        };
        if (typeof parsed.reply !== "string" || !parsed.reply.trim()) {
          throw new Error("Missing reply field");
        }
        return finalizeParsed(parsed, model);
      } catch (err) {
        lastErr = err;
      }
    }
  }

  // Free-tier Groq failover when Gemini models are busy or rate-limited
  if (groqKey) {
    const groqShapeHint =
      focusMode === "custom_topic"
        ? `Return ONLY valid JSON: {"reply":"...","quickReplies":["..."],"stage":"custom_topic"|"ready","readyToActivate":false|true,"profilePatch":{"topics":[...],"misc_topics":[...],"ignore":[...]}} (omit unchanged profilePatch keys).`
        : `Return ONLY valid JSON: {"reply":"...","quickReplies":["..."],"stage":"topics"|"weights_geo"|"markets"|"misc_sports"|"custom_topic"|"delivery_contact"|"ready","readyToActivate":false|true,"profilePatch":{...}} (omit unchanged profilePatch keys).`;

    for (const gModel of GROQ_CHAT_CHAIN) {
      try {
        const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${groqKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: gModel,
            temperature: 0.35,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: `${systemInstruction}\n\n${groqShapeHint}` },
              { role: "user", content: prompt },
            ],
          }),
          signal: AbortSignal.timeout(20000),
        });
        if (!res.ok) continue;
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const raw = (json.choices?.[0]?.message?.content || "").trim();
        if (!raw) continue;
        const parsed = JSON.parse(raw) as {
          reply: string;
          quickReplies?: string[];
          stage?: InterviewStage;
          readyToActivate?: boolean;
          profilePatch?: Record<string, unknown>;
        };
        if (typeof parsed.reply !== "string" || !parsed.reply.trim()) continue;
        return finalizeParsed(parsed, `groq:${gModel}`);
      } catch (err) {
        lastErr = err;
      }
    }
  }

  console.error("All Gemini/Groq chat models failed, falling back:", lastErr);
  const fallback =
    focusMode === "custom_topic"
      ? runCustomTopicFallback(messages, baseProfile)
      : runFallbackTurn(messages, baseProfile);
  return { ...fallback, fallbackReason: "api_error" };
}
