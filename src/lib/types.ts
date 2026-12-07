export interface TopicPreference {
  name: string;
  weight: number; // 0..1, normalized to sum to 1.0
  focus: string[];
  search_terms?: string[];
}

export interface MiscTopicPreference {
  name: string;
  focus: string[];
  search_terms?: string[];
}

export type SectionKey =
  | "market_snapshot"
  | "price_changes"
  | "economic_events"
  | "stories"
  | "stock_of_the_day"
  | "sports"
  | "misc";

export interface NewsletterProfile {
  newsletter_title: string;
  user: {
    name: string;
    email: string;
    timezone: string;
  };
  topics: TopicPreference[];
  geography: {
    us: number;
    global: number;
  };
  markets: {
    indexes: string[]; // catalog ids e.g. sp500, dow, nasdaq, ftse100
    commodities: string[]; // catalog ids e.g. wti, brent, natgas, gold, silver, copper, btc
  };
  ignore: string[];
  allow_exceptions: string[];
  format: {
    target_read_minutes: number;
    sections: SectionKey[];
    stories: {
      max: number;
      per_story: string;
    };
    tone: string;
  };
  economic_events: {
    title: string;
    max: number;
    min_score: number;
    priority: string[];
    exclude: string[];
  };
  stock_of_the_day: {
    title: string;
    min_score: number;
    sector_preference: string[];
    other_movers_max: number;
  };
  price_change: {
    window: string;
    sparkline: boolean;
    cause_note: {
      small_move_threshold_pct: number;
    };
  };
  sports: {
    teams: string[];
    include_game_recaps: boolean;
    include_team_sales: boolean;
    min_score: number;
  };
  misc_topics: MiscTopicPreference[];
  delivery: {
    time_et: string;
    time_local?: string;
    weekdays_only: boolean;
  };
}

export type SubscriberStatus =
  | "pending"
  | "active"
  | "paused"
  | "unsubscribed"
  | "suppressed";

export interface SubscriberRecord {
  id: string;
  auth_user_id?: string | null;
  email: string;
  name: string;
  newsletter_title: string;
  profile_json: NewsletterProfile;
  preference_hash?: string;
  timezone: string;
  delivery_time_local: string;
  weekdays_only: boolean;
  status: SubscriberStatus;
  double_opt_in_confirmed_at: string | null;
  suppressed_at?: string | null;
  suppressed_reason?: string | null;
  manage_token: string;
  created_at: string;
  updated_at: string;
}

export interface DigestRunRecord {
  id: string;
  subscriber_id: string;
  edition_date?: string;
  preference_hash?: string | null;
  status: string;
  subject: string;
  html_content: string | null;
  word_count: number;
  fact_check_passed: boolean;
  provider_message_id?: string | null;
  resend_email_id: string | null;
  error_message: string | null;
  created_at: string;
  updated_at?: string;
}

export type EmailType =
  | "auth_otp"
  | "auth_magic_link"
  | "double_opt_in"
  | "newsletter"
  | "sample"
  | "welcome";

export interface EmailSendLogRecord {
  id: string;
  subscriber_id: string | null;
  user_email: string;
  email_type: EmailType;
  edition_date: string | null;
  idempotency_key: string;
  status: "queued" | "sending" | "sent" | "failed" | "deferred_cap" | "suppressed";
  provider: string;
  provider_message_id: string | null;
  attempts: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  role: "assistant" | "user";
  content: string;
  quickReplies?: string[];
  timestamp: string;
}

export type InterviewStage =
  | "topics"
  | "weights_geo"
  | "markets"
  | "misc_sports"
  | "custom_topic"
  | "delivery_contact"
  | "ready";

export interface ChatTurnResponse {
  reply: string;
  quickReplies: string[];
  stage: InterviewStage;
  readyToActivate: boolean;
  profile: NewsletterProfile;
  mode: "gemini" | "fallback";
  fallbackReason?: "missing_key" | "api_error";
  modelUsed?: string;
}

export interface StoryItem {
  id: string;
  title: string;
  summary: string;
  analysis?: string;
  link: string;
  source: string;
  topic: string;
  category: "core" | "misc" | "sports" | "custom";
  region: "US" | "GLOBAL";
  publishedAt: string;
  tier: 1 | 2 | 3;
  score: number;
  qualityScore?: number;
  matchReasons: string[];
  isLive: boolean;
}

export interface StoryFeedResponse {
  editionStories: StoryItem[];
  moreStories: StoryItem[];
  miscStories: StoryItem[];
  fetchedAt: string;
  liveSourceCount: number;
  mode: "live" | "mixed" | "curated";
  aiCurated?: boolean;
  filteredOutCount?: number;
}
