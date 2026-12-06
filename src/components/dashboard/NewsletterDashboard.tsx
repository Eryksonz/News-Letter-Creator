"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Loader2,
  Newspaper,
  Save,
  Settings2,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { createDefaultProfile, normalizeProfile } from "@/lib/catalog";
import type {
  DigestRunRecord,
  NewsletterProfile,
  StoryFeedResponse,
  StoryItem,
  SubscriberRecord,
} from "@/lib/types";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SiteFooter } from "@/components/SiteFooter";
import { EditionReader } from "./EditionReader";
import { MoreStoriesFeed } from "./MoreStoriesFeed";
import { TopicWeightsPanel } from "./TopicWeightsPanel";
import { FormatDeliveryPanel } from "./FormatDeliveryPanel";

type DashboardTab = "edition" | "more" | "topics" | "delivery";

const DASHBOARD_PROFILE_KEY = "briefing_studio_dashboard_profile_v1";
const ONBOARDING_DRAFT_KEY = "briefing_studio_onboarding_v2";
const SAVED_STORIES_KEY = "briefing_studio_saved_stories_v1";

interface NewsletterDashboardProps {
  manageToken?: string;
}

export function NewsletterDashboard({ manageToken }: NewsletterDashboardProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<DashboardTab>("edition");

  const [profile, setProfile] = useState<NewsletterProfile>(() => createDefaultProfile());
  const [subscriber, setSubscriber] = useState<SubscriberRecord | null>(null);
  const [runs, setRuns] = useState<DigestRunRecord[]>([]);
  const [manageUrl, setManageUrl] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(Boolean(manageToken));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const [hasUnsavedServerChanges, setHasUnsavedServerChanges] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Live stories & email preview state
  const [storyFeed, setStoryFeed] = useState<StoryFeedResponse | null>(null);
  const [loadingStories, setLoadingStories] = useState(false);
  const [emailHtml, setEmailHtml] = useState("");
  const [loadingEmail, setLoadingEmail] = useState(false);

  // Interactive personalization signals
  const [boostedTopics, setBoostedTopics] = useState<string[]>([]);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [savedStories, setSavedStories] = useState<StoryItem[]>([]);

  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setNotice(null), 5000);
  }, []);

  // Load saved bookmarks from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SAVED_STORIES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as StoryItem[];
        if (Array.isArray(parsed)) setSavedStories(parsed);
      }
    } catch {
      // ignore
    }
  }, []);

  // Initial hydration: either from subscriber token API or localStorage / onboarding draft
  const loadSubscriberByToken = useCallback(async (token: string) => {
    setInitialLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/subscribers/${encodeURIComponent(token)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Subscription not found");
      const sub = data.subscriber as SubscriberRecord;
      setSubscriber(sub);
      setProfile(normalizeProfile(sub.profile_json));
      setRuns((data.runs as DigestRunRecord[]) || []);
      if (typeof window !== "undefined") {
        setManageUrl(`${window.location.origin}/manage/${sub.manage_token}`);
      }
      setHasUnsavedServerChanges(false);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load subscription");
    } finally {
      setInitialLoading(false);
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (manageToken) {
      loadSubscriberByToken(manageToken);
      return;
    }

    // Local / standalone dashboard hydration
    try {
      const onboardingRaw = sessionStorage.getItem(ONBOARDING_DRAFT_KEY);
      const dashboardRaw = localStorage.getItem(DASHBOARD_PROFILE_KEY);
      if (dashboardRaw) {
        setProfile(normalizeProfile(JSON.parse(dashboardRaw)));
      } else if (onboardingRaw) {
        const parsed = JSON.parse(onboardingRaw) as { profile?: NewsletterProfile };
        if (parsed.profile) {
          setProfile(normalizeProfile(parsed.profile));
        }
      }
    } catch {
      // ignore
    }
    setHydrated(true);
  }, [manageToken, loadSubscriberByToken]);

  // Persist local profile edits so refreshing or switching to "/" preserves changes
  useEffect(() => {
    if (!hydrated || manageToken) return;
    try {
      localStorage.setItem(DASHBOARD_PROFILE_KEY, JSON.stringify(profile));
      const existingOnboarding = sessionStorage.getItem(ONBOARDING_DRAFT_KEY);
      const parsed = existingOnboarding ? JSON.parse(existingOnboarding) : {};
      sessionStorage.setItem(
        ONBOARDING_DRAFT_KEY,
        JSON.stringify({ ...parsed, profile })
      );
    } catch {
      // ignore
    }
  }, [profile, hydrated, manageToken]);

  // Fetch personalized live stories + email HTML whenever profile or feedback signals change (debounced)
  const fetchStoriesAndEmail = useCallback(
    async (
      targetProfile: NewsletterProfile,
      opts?: { refresh?: boolean; boosted?: string[]; dismissed?: string[] }
    ) => {
      setLoadingStories(true);
      setLoadingEmail(true);
      try {
        const storyRes = await fetch("/api/stories/recommended", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            profile: targetProfile,
            boostedTopics: opts?.boosted ?? boostedTopics,
            dismissedIds: opts?.dismissed ?? dismissedIds,
            refresh: Boolean(opts?.refresh),
          }),
        });
        const feedData = (await storyRes.json()) as StoryFeedResponse;
        if (storyRes.ok && Array.isArray(feedData.editionStories)) {
          setStoryFeed(feedData);

          const previewRes = await fetch("/api/preview", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              profile: targetProfile,
              manageUrl: manageUrl || undefined,
              editionStories: feedData.editionStories,
              miscStories: feedData.miscStories,
              moreStories: feedData.moreStories,
            }),
          });
          const previewData = await previewRes.json();
          if (previewRes.ok && previewData.html) {
            setEmailHtml(previewData.html);
          }
        }
      } catch {
        // Fallback to standard preview if story feed fails
        try {
          const previewRes = await fetch("/api/preview", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ profile: targetProfile, manageUrl: manageUrl || undefined }),
          });
          const previewData = await previewRes.json();
          if (previewRes.ok && previewData.html) setEmailHtml(previewData.html);
        } catch {
          // ignore
        }
      } finally {
        setLoadingStories(false);
        setLoadingEmail(false);
      }
    },
    [boostedTopics, dismissedIds, manageUrl]
  );

  // Build a stable signature for profile fields that affect stories/rendering
  const profileSignature = useMemo(
    () =>
      JSON.stringify({
        title: profile.newsletter_title,
        name: profile.user.name,
        topics: profile.topics,
        geo: profile.geography,
        markets: profile.markets,
        sections: profile.format.sections,
        max: profile.format.stories.max,
        mins: profile.format.target_read_minutes,
        sports: profile.sports,
        misc: profile.misc_topics,
        ignore: profile.ignore,
        delivery: profile.delivery,
      }),
    [profile]
  );

  useEffect(() => {
    if (!hydrated || loadError) return;
    const handle = setTimeout(() => {
      fetchStoriesAndEmail(profile);
    }, 350);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, loadError, profileSignature, boostedTopics, dismissedIds]);

  const handleProfileChange = useCallback(
    (next: NewsletterProfile) => {
      setProfile(next);
      if (subscriber) setHasUnsavedServerChanges(true);
    },
    [subscriber]
  );

  const bookmarkedIds = useMemo(
    () => new Set(savedStories.map((s) => s.id)),
    [savedStories]
  );

  const handleToggleBookmark = useCallback(
    (story: StoryItem) => {
      setSavedStories((prev) => {
        const exists = prev.some((s) => s.id === story.id);
        const next = exists
          ? prev.filter((s) => s.id !== story.id)
          : [story, ...prev].slice(0, 50);
        try {
          localStorage.setItem(SAVED_STORIES_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    },
    []
  );

  const handleBoostTopic = useCallback(
    (topicName: string) => {
      setBoostedTopics((prev) =>
        prev.some((t) => t.toLowerCase() === topicName.toLowerCase())
          ? prev
          : [...prev, topicName]
      );

      // Also nudge topic weight up +5% if it's one of the user's weighted topics
      setProfile((prev) => {
        const existing = prev.topics.find(
          (t) => t.name.toLowerCase() === topicName.toLowerCase()
        );
        if (!existing || prev.topics.length <= 1) return prev;
        const targetWeight = Math.min(0.85, existing.weight + 0.05);
        const others = prev.topics.filter(
          (t) => t.name.toLowerCase() !== topicName.toLowerCase()
        );
        const othersSum = others.reduce((acc, t) => acc + t.weight, 0) || 1;
        const remainder = Math.max(0.05, 1 - targetWeight);
        return normalizeProfile({
          ...prev,
          topics: prev.topics.map((t) =>
            t.name.toLowerCase() === topicName.toLowerCase()
              ? { ...t, weight: targetWeight }
              : { ...t, weight: (t.weight / othersSum) * remainder }
          ),
        });
      });

      if (subscriber) setHasUnsavedServerChanges(true);
      showNotice(`Boosted ${topicName} — weights & recommendations updated.`);
    },
    [subscriber, showNotice]
  );

  const handleDismissStory = useCallback(
    (story: StoryItem) => {
      setDismissedIds((prev) => [...prev, story.id]);
      setStoryFeed((prev) =>
        prev
          ? {
              ...prev,
              moreStories: prev.moreStories.filter((s) => s.id !== story.id),
            }
          : prev
      );
      showNotice("Story hidden. We'll prioritize other angles in your feed.");
    },
    [showNotice]
  );

  const handleSaveToCloud = useCallback(async () => {
    setBusyAction("save");
    try {
      const activeToken = subscriber?.manage_token || manageToken;
      if (activeToken) {
        const res = await fetch(`/api/subscribers/${encodeURIComponent(activeToken)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ profile_json: normalizeProfile(profile) }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to save preferences");
        setSubscriber(data.subscriber);
        setProfile(normalizeProfile(data.subscriber.profile_json));
        setHasUnsavedServerChanges(false);
        showNotice("Preferences saved! Your next scheduled edition will use these weights.");
      } else {
        if (!profile.user.email || !profile.user.email.includes("@")) {
          setActiveTab("delivery");
          showNotice("Add your delivery email in Format & Delivery to save & sync your newsletter.");
          return;
        }
        const res = await fetch("/api/subscribers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ profile: normalizeProfile(profile), sendWelcome: false }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to save subscription");
        setSubscriber(data.subscriber);
        setManageUrl(data.manageUrl || null);
        setHasUnsavedServerChanges(false);
        showNotice("Saved! Your personal dashboard link is ready.");
      }
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Could not save preferences.");
    } finally {
      setBusyAction(null);
    }
  }, [subscriber, manageToken, profile, showNotice]);

  const handleLookupEmail = useCallback(
    async (email: string) => {
      setBusyAction("lookup");
      try {
        const res = await fetch(`/api/subscribers?email=${encodeURIComponent(email)}`);
        const data = await res.json();
        if (!res.ok || !data.manageToken) {
          throw new Error(data.error || "No saved subscription found for that email.");
        }
        router.push(`/manage/${encodeURIComponent(data.manageToken)}`);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : "Email lookup failed.");
      } finally {
        setBusyAction(null);
      }
    },
    [router, showNotice]
  );

  const handleUpdateStatus = useCallback(
    async (status: "active" | "paused" | "unsubscribed") => {
      const activeToken = subscriber?.manage_token || manageToken;
      if (!activeToken) return;
      setBusyAction(status);
      try {
        const res = await fetch(`/api/subscribers/${encodeURIComponent(activeToken)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Status update failed");
        setSubscriber(data.subscriber);
        showNotice(`Delivery status updated to ${status}.`);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : "Status update failed.");
      } finally {
        setBusyAction(null);
      }
    },
    [subscriber, manageToken, showNotice]
  );

  const handleSendSample = useCallback(async () => {
    const activeToken = subscriber?.manage_token || manageToken;
    if (!activeToken) return;
    setBusyAction("sample");
    try {
      // Save latest unsaved profile tweaks first so the sample email matches what's on screen
      if (hasUnsavedServerChanges) {
        await fetch(`/api/subscribers/${encodeURIComponent(activeToken)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ profile_json: normalizeProfile(profile) }),
        });
        setHasUnsavedServerChanges(false);
      }

      const res = await fetch("/api/digest/send-sample", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: activeToken, liveEngine: false }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send sample");
      if (data.emailResult?.status === "sent") {
        showNotice(`Sample edition sent to ${subscriber?.email || profile.user.email}!`);
      } else {
        showNotice(data.emailResult?.message || "Sample edition recorded in history.");
      }
      // Refresh runs list
      const subRes = await fetch(`/api/subscribers/${encodeURIComponent(activeToken)}`);
      if (subRes.ok) {
        const subData = await subRes.json();
        setRuns(subData.runs || []);
      }
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Send failed.");
    } finally {
      setBusyAction(null);
    }
  }, [subscriber, manageToken, hasUnsavedServerChanges, profile, showNotice]);

  const handleDownloadZip = useCallback(async () => {
    setBusyAction("zip");
    try {
      const slug = (profile.newsletter_title || "my-daily-briefing")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 44);
      const res = await fetch("/api/github/download-zip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: normalizeProfile(profile), repoName: slug || "my-daily-briefing" }),
      });
      if (!res.ok) throw new Error("Failed to build ZIP");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${slug || "my-daily-briefing"}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showNotice("Downloaded standalone newsletter repository ZIP.");
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "ZIP export failed.");
    } finally {
      setBusyAction(null);
    }
  }, [profile, showNotice]);

  if (initialLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-2 bg-white text-sm text-[#737373] dark:bg-[#0A0A0A] dark:text-[#A3A3A3]">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>Loading your newsletter dashboard...</span>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-white p-6 text-center dark:bg-[#0A0A0A]">
        <h1 className="font-serif text-2xl font-bold text-[#111111] dark:text-[#FAFAFA]">
          Subscription not found
        </h1>
        <p className="mt-2 text-sm text-[#737373] dark:text-[#A3A3A3]">{loadError}</p>
        <div className="mt-6 flex gap-3">
          <Link
            href="/dashboard"
            className="rounded-full border border-[#111111] bg-[#111111] px-5 py-2.5 text-xs font-semibold text-white dark:border-white dark:bg-white dark:text-[#0A0A0A]"
          >
            Open Dashboard
          </Link>
          <Link
            href="/"
            className="rounded-full border border-[#E5E5E5] px-5 py-2.5 text-xs font-semibold text-[#111111] dark:border-[#262626] dark:text-[#FAFAFA]"
          >
            Build New Briefing
          </Link>
        </div>
      </div>
    );
  }

  const tabs: { id: DashboardTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    {
      id: "edition",
      label: "Today's Edition",
      icon: <Newspaper className="h-3.5 w-3.5" />,
    },
    {
      id: "more",
      label: "More Stories",
      icon: <Sparkles className="h-3.5 w-3.5" />,
      badge: storyFeed?.moreStories.length,
    },
    {
      id: "topics",
      label: "Topics & Weights",
      icon: <SlidersHorizontal className="h-3.5 w-3.5" />,
      badge: profile.topics.length,
    },
    {
      id: "delivery",
      label: "Format & Delivery",
      icon: <Settings2 className="h-3.5 w-3.5" />,
    },
  ];

  return (
    <div className="flex min-h-[100dvh] flex-col bg-white text-[#111111] transition-colors dark:bg-[#0A0A0A] dark:text-[#FAFAFA]">
      {/* Sticky Minimalist Header */}
      <header className="sticky top-0 z-30 border-b border-[#EFEFEF] bg-white/90 backdrop-blur-md dark:border-[#1E1E1E] dark:bg-[#0A0A0A]/90">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#E5E5E5] text-[#525252] transition-colors hover:border-[#111111] hover:text-[#111111] dark:border-[#262626] dark:text-[#A3A3A3] dark:hover:border-white dark:hover:text-white"
              title="Back to Briefing Studio"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </Link>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate font-serif text-base font-bold tracking-tight text-[#111111] dark:text-[#FAFAFA]">
                  {profile.newsletter_title || "Daily Briefing"}
                </h1>
                {subscriber && (
                  <span
                    className={`hidden rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase sm:inline-block ${
                      subscriber.status === "active"
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : subscriber.status === "paused"
                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                        : "bg-neutral-200 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"
                    }`}
                  >
                    {subscriber.status}
                  </span>
                )}
              </div>
              <p className="hidden truncate text-[11px] text-[#737373] dark:text-[#A3A3A3] sm:block">
                Newsletter Dashboard · {profile.topics.length} beats ·{" "}
                {Math.round(profile.geography.us * 100)}% US /{" "}
                {Math.round(profile.geography.global * 100)}% Global
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {subscriber ? (
              <button
                type="button"
                onClick={handleSaveToCloud}
                disabled={busyAction === "save" || !hasUnsavedServerChanges}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-all ${
                  hasUnsavedServerChanges
                    ? "border border-[#111111] bg-[#111111] text-white hover:opacity-90 dark:border-white dark:bg-white dark:text-[#0A0A0A]"
                    : "border border-[#E5E5E5] text-[#737373] dark:border-[#262626] dark:text-[#737373]"
                }`}
              >
                {busyAction === "save" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : hasUnsavedServerChanges ? (
                  <Save className="h-3.5 w-3.5" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                <span>{hasUnsavedServerChanges ? "Save Changes" : "Saved"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSaveToCloud}
                disabled={busyAction === "save"}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#111111] bg-[#111111] px-3.5 text-xs font-medium text-white transition-all hover:opacity-90 dark:border-white dark:bg-white dark:text-[#0A0A0A]"
              >
                {busyAction === "save" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">Save Profile</span>
                <span className="sm:hidden">Save</span>
              </button>
            )}
            <ThemeToggle />
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <nav
            aria-label="Dashboard sections"
            className="flex flex-wrap gap-1.5 pb-2.5 pt-1"
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all ${
                    active
                      ? "bg-[#111111] text-white dark:bg-white dark:text-[#0A0A0A]"
                      : "text-[#525252] hover:bg-[#F5F5F5] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:bg-[#1A1A1A] dark:hover:text-white"
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                  {typeof tab.badge === "number" && tab.badge > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums ${
                        active
                          ? "bg-white/20 text-white dark:bg-[#0A0A0A]/15 dark:text-[#0A0A0A]"
                          : "bg-[#EFEFEF] text-[#525252] dark:bg-[#222222] dark:text-[#A3A3A3]"
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {notice && (
          <div className="animate-step-forward mb-5 flex items-center justify-between gap-3 rounded-xl border border-[#111111] bg-[#FAFAFA] px-4 py-3 text-xs font-medium text-[#111111] dark:border-white/40 dark:bg-[#141414] dark:text-[#FAFAFA]">
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-[#737373] hover:text-[#111111] dark:hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === "edition" && (
          <EditionReader
            profile={profile}
            editionStories={storyFeed?.editionStories || []}
            miscStories={storyFeed?.miscStories || []}
            moreStories={storyFeed?.moreStories || []}
            emailHtml={emailHtml}
            loadingStories={loadingStories}
            loadingEmail={loadingEmail}
            liveSourceCount={storyFeed?.liveSourceCount || 0}
            feedMode={storyFeed?.mode || "curated"}
            runs={runs}
            bookmarkedIds={bookmarkedIds}
            onToggleBookmark={handleToggleBookmark}
            onBoostTopic={handleBoostTopic}
            onRefreshStories={() => fetchStoriesAndEmail(profile, { refresh: true })}
            onOpenMoreStories={() => setActiveTab("more")}
            onOpenTopics={() => setActiveTab("topics")}
            onSendSample={subscriber ? handleSendSample : undefined}
            sendingSample={busyAction === "sample"}
            hasSubscriberToken={Boolean(subscriber)}
          />
        )}

        {activeTab === "more" && (
          <MoreStoriesFeed
            profile={profile}
            stories={storyFeed?.moreStories || []}
            savedStories={savedStories}
            loading={loadingStories}
            liveSourceCount={storyFeed?.liveSourceCount || 0}
            feedMode={storyFeed?.mode || "curated"}
            aiCurated={storyFeed?.aiCurated}
            filteredOutCount={storyFeed?.filteredOutCount}
            boostedTopics={boostedTopics}
            bookmarkedIds={bookmarkedIds}
            onToggleBookmark={handleToggleBookmark}
            onBoostTopic={handleBoostTopic}
            onDismissStory={handleDismissStory}
            onRefresh={() => fetchStoriesAndEmail(profile, { refresh: true })}
            onOpenTopics={() => setActiveTab("topics")}
          />
        )}

        {activeTab === "topics" && (
          <TopicWeightsPanel
            profile={profile}
            onChangeProfile={handleProfileChange}
          />
        )}

        {activeTab === "delivery" && (
          <FormatDeliveryPanel
            profile={profile}
            subscriber={subscriber}
            manageUrl={manageUrl}
            busyAction={busyAction}
            onChangeProfile={handleProfileChange}
            onSaveToCloud={handleSaveToCloud}
            onLookupEmail={handleLookupEmail}
            onUpdateStatus={subscriber ? handleUpdateStatus : undefined}
            onSendSample={subscriber ? handleSendSample : undefined}
            onDownloadZip={handleDownloadZip}
          />
        )}
      </main>

      <SiteFooter />
    </div>
  );
}
