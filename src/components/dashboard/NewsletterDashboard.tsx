"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Loader2, LogOut } from "lucide-react";
import { authClient } from "@/lib/auth-client";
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
  const [authUser, setAuthUser] = useState<{ id: string; email: string; name: string } | null>(null);
  const [subscriber, setSubscriber] = useState<SubscriberRecord | null>(null);
  const [runs, setRuns] = useState<DigestRunRecord[]>([]);
  const [manageUrl, setManageUrl] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const [hasUnsavedServerChanges, setHasUnsavedServerChanges] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [storyFeed, setStoryFeed] = useState<StoryFeedResponse | null>(null);
  const [loadingStories, setLoadingStories] = useState(false);
  const [emailHtml, setEmailHtml] = useState("");
  const [loadingEmail, setLoadingEmail] = useState(false);

  const [boostedTopics, setBoostedTopics] = useState<string[]>([]);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [savedStories, setSavedStories] = useState<StoryItem[]>([]);

  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setNotice(null), 4500);
  }, []);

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

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/me");
        if (res.ok) {
          const data = await res.json();
          if (!cancelled && data.authenticated && data.user) {
            setAuthUser(data.user);
            if (data.subscriber) {
              const sub = data.subscriber as SubscriberRecord;
              setSubscriber(sub);
              setProfile(normalizeProfile(sub.profile_json));
              setRuns((data.runs as DigestRunRecord[]) || []);
              if (Array.isArray(data.savedStories)) {
                setSavedStories(data.savedStories as StoryItem[]);
              }
              setHasUnsavedServerChanges(false);
              setInitialLoading(false);
              setHydrated(true);
              return;
            }
          }
        }
      } catch {
        // Fallback to local draft for unsigned preview
      }

      if (!cancelled) {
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
        setInitialLoading(false);
        setHydrated(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [manageToken, loadSubscriberByToken]);

  useEffect(() => {
    if (!hydrated || manageToken) return;
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(DASHBOARD_PROFILE_KEY, JSON.stringify(profile));
        const existingOnboarding = sessionStorage.getItem(ONBOARDING_DRAFT_KEY);
        const parsed = existingOnboarding ? JSON.parse(existingOnboarding) : {};
        sessionStorage.setItem(ONBOARDING_DRAFT_KEY, JSON.stringify({ ...parsed, profile }));
      } catch {
        // ignore
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [profile, hydrated, manageToken]);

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
        try {
          const previewRes = await fetch("/api/preview", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              profile: targetProfile,
              manageUrl: manageUrl || undefined,
            }),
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
      if (authUser && subscriber) {
        fetch("/api/me", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "toggle_bookmark", story }),
        }).catch(() => {});
      }
    },
    [authUser, subscriber]
  );

  const handleBoostTopic = useCallback(
    (topicName: string) => {
      setBoostedTopics((prev) =>
        prev.some((t) => t.toLowerCase() === topicName.toLowerCase())
          ? prev
          : [...prev, topicName]
      );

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
      showNotice(`Boosted ${topicName}`);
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
      showNotice("Hidden from your feed");
    },
    [showNotice]
  );

  const handleSaveToCloud = useCallback(async () => {
    setBusyAction("save");
    try {
      // Prefer authenticated Better Auth session (`/api/me`)
      if (authUser) {
        const res = await fetch("/api/me", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ profile_json: normalizeProfile(profile) }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to save");
        setSubscriber(data.subscriber);
        setProfile(normalizeProfile(data.subscriber.profile_json));
        setHasUnsavedServerChanges(false);
        showNotice("Saved to your newsletter account");
        return;
      }

      const activeToken = subscriber?.manage_token || manageToken;
      if (activeToken) {
        const res = await fetch(`/api/subscribers/${encodeURIComponent(activeToken)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ profile_json: normalizeProfile(profile) }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to save");
        setSubscriber(data.subscriber);
        setProfile(normalizeProfile(data.subscriber.profile_json));
        setHasUnsavedServerChanges(false);
        showNotice("Saved to your newsletter profile");
      } else {
        router.push("/login");
      }
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Could not save");
    } finally {
      setBusyAction(null);
    }
  }, [authUser, subscriber, manageToken, profile, router, showNotice]);

  const handleLookupEmail = useCallback(
    async () => {
      router.push("/login");
    },
    [router]
  );

  const handleSignOut = useCallback(async () => {
    await authClient.signOut();
    setAuthUser(null);
    setSubscriber(null);
    setRuns([]);
    router.push("/login");
    router.refresh();
  }, [router]);

  const handleUpdateStatus = useCallback(
    async (status: "active" | "paused" | "unsubscribed") => {
      setBusyAction(status);
      try {
        if (authUser) {
          const res = await fetch("/api/me", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Status update failed");
          setSubscriber(data.subscriber);
          showNotice(`Subscription ${status}`);
          return;
        }
        const activeToken = subscriber?.manage_token || manageToken;
        if (!activeToken) return;
        const res = await fetch(`/api/subscribers/${encodeURIComponent(activeToken)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Status update failed");
        setSubscriber(data.subscriber);
        showNotice(`Subscription ${status}`);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : "Update failed");
      } finally {
        setBusyAction(null);
      }
    },
    [authUser, subscriber, manageToken, showNotice]
  );

  const handleSendSample = useCallback(async () => {
    const activeToken = subscriber?.manage_token || manageToken;
    if (!authUser && !activeToken) return;
    setBusyAction("sample");
    try {
      if (hasUnsavedServerChanges) {
        await handleSaveToCloud();
      }

      const res = await fetch("/api/digest/send-sample", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(activeToken ? { token: activeToken } : {}),
          liveEngine: false,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send sample");
      if (data.emailResult?.status === "sent") {
        showNotice(`Sample sent to ${subscriber?.email || profile.user.email}`);
      } else {
        showNotice(data.emailResult?.message || "Sample recorded");
      }
      if (authUser) {
        const meRes = await fetch("/api/me");
        if (meRes.ok) {
          const meData = await meRes.json();
          setRuns(meData.runs || []);
        }
      } else if (activeToken) {
        const subRes = await fetch(`/api/subscribers/${encodeURIComponent(activeToken)}`);
        if (subRes.ok) {
          const subData = await subRes.json();
          setRuns(subData.runs || []);
        }
      }
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Send failed");
    } finally {
      setBusyAction(null);
    }
  }, [authUser, subscriber, manageToken, hasUnsavedServerChanges, handleSaveToCloud, profile, showNotice]);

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
        body: JSON.stringify({
          profile: normalizeProfile(profile),
          repoName: slug || "my-daily-briefing",
        }),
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
      showNotice("Downloaded repository ZIP");
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "ZIP export failed");
    } finally {
      setBusyAction(null);
    }
  }, [profile, showNotice]);

  if (initialLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-2 bg-white text-sm text-[#737373] dark:bg-[#0A0A0A] dark:text-[#A3A3A3]">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>Loading dashboard...</span>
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
            className="rounded-full border border-[#111111] px-5 py-2 text-xs font-medium text-[#111111] transition-colors hover:bg-[#111111] hover:text-white dark:border-white dark:text-white dark:hover:bg-white dark:hover:text-[#0A0A0A]"
          >
            Open Dashboard
          </Link>
          <Link
            href="/"
            className="rounded-full px-4 py-2 text-xs font-medium text-[#737373] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
          >
            Builder
          </Link>
        </div>
      </div>
    );
  }

  const tabs: { id: DashboardTab; label: string; count?: number }[] = [
    { id: "edition", label: "Edition" },
    { id: "more", label: "More stories", count: storyFeed?.moreStories.length },
    { id: "topics", label: "Topics" },
    { id: "delivery", label: "Settings" },
  ];

  const isNarrowTab = activeTab === "topics" || activeTab === "delivery";

  return (
    <div className="flex min-h-[100dvh] flex-col bg-white text-[#111111] transition-colors dark:bg-[#0A0A0A] dark:text-[#FAFAFA]">
      {/* Zero-noise Top Header matching Briefing Studio */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md dark:bg-[#0A0A0A]/90">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-3 px-5">
          <Link
            href="/"
            className="text-sm font-semibold tracking-tight text-[#111111] transition-opacity hover:opacity-70 dark:text-[#FAFAFA]"
          >
            Briefing Studio
          </Link>

          {/* Quiet Desktop Nav */}
          <nav aria-label="Dashboard sections" className="hidden items-center gap-6 sm:flex">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative py-1 text-xs transition-colors ${
                    active
                      ? "font-semibold text-[#111111] dark:text-[#FAFAFA]"
                      : "font-medium text-[#737373] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
                  }`}
                >
                  <span>{tab.label}</span>
                  {typeof tab.count === "number" && tab.count > 0 && (
                    <span className="ml-1.5 font-mono text-[11px] font-normal text-[#A3A3A3] tabular-nums dark:text-[#737373]">
                      {tab.count}
                    </span>
                  )}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-1 h-[1.5px] rounded-full bg-[#111111] dark:bg-white" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Quiet Right Controls */}
          <div className="flex items-center gap-1.5">
            {authUser || subscriber ? (
              <>
                <button
                  type="button"
                  onClick={handleSaveToCloud}
                  disabled={busyAction === "save" || (Boolean(subscriber) && !hasUnsavedServerChanges)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all ${
                    hasUnsavedServerChanges || !subscriber
                      ? "bg-[#111111] text-white hover:opacity-85 dark:bg-white dark:text-[#0A0A0A]"
                      : "text-[#A3A3A3] dark:text-[#737373]"
                  }`}
                >
                  {busyAction === "save" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : subscriber && !hasUnsavedServerChanges ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : null}
                  <span>{hasUnsavedServerChanges || !subscriber ? "Save" : "Saved"}</span>
                </button>
                {authUser && (
                  <button
                    type="button"
                    onClick={handleSignOut}
                    title={`Sign out (${authUser.email})`}
                    className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-[#737373] transition-colors hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">Sign out</span>
                  </button>
                )}
              </>
            ) : (
              <Link
                href="/login"
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#111111] px-3.5 text-xs font-medium text-white transition-opacity hover:opacity-85 dark:bg-white dark:text-[#0A0A0A]"
              >
                <span>Sign in</span>
              </Link>
            )}
            <ThemeToggle />
          </div>
        </div>

        {/* Clean Mobile Nav Row */}
        <nav
          aria-label="Mobile dashboard sections"
          className="mx-auto flex max-w-4xl items-center gap-5 border-b border-[#F2F2F2] px-5 pb-2.5 pt-0.5 dark:border-[#1A1A1A] sm:hidden"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative py-1 text-xs transition-colors ${
                  active
                    ? "font-semibold text-[#111111] dark:text-[#FAFAFA]"
                    : "font-medium text-[#737373] dark:text-[#A3A3A3]"
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === "number" && tab.count > 0 && (
                  <span className="ml-1 font-mono text-[10px] font-normal text-[#A3A3A3] tabular-nums">
                    {tab.count}
                  </span>
                )}
                {active && (
                  <span className="absolute inset-x-0 -bottom-1 h-[1.5px] rounded-full bg-[#111111] dark:bg-white" />
                )}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Open Focus Canvas */}
      <main
        className={`mx-auto w-full flex-1 px-5 py-8 sm:py-12 ${
          isNarrowTab ? "max-w-xl" : "max-w-2xl"
        }`}
      >
        {notice && (
          <div className="animate-step-forward mb-6 flex items-center justify-between gap-3 border-b border-[#EFEFEF] pb-3 text-xs text-[#525252] dark:border-[#222222] dark:text-[#A3A3A3]">
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-[#A3A3A3] hover:text-[#111111] dark:hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        <div key={activeTab} className="animate-step-forward">
          {activeTab === "edition" && (
            <EditionReader
              profile={profile}
              editionStories={storyFeed?.editionStories || []}
              miscStories={storyFeed?.miscStories || []}
              moreStories={storyFeed?.moreStories || []}
              emailHtml={emailHtml}
              loadingStories={loadingStories}
              loadingEmail={loadingEmail}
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
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
