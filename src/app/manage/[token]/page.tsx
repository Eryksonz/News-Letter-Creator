"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  Loader2,
  Mail,
  MessageSquare,
  Newspaper,
  PauseCircle,
  PlayCircle,
  Send,
  Trash2,
} from "lucide-react";
import { MARKET_ASSETS } from "@/lib/catalog";
import type { DigestRunRecord, SubscriberRecord } from "@/lib/types";
import { EmailPreviewModal } from "@/components/EmailPreviewModal";

export default function ManageSubscriberPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const [subscriber, setSubscriber] = useState<SubscriberRecord | null>(null);
  const [runs, setRuns] = useState<DigestRunRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState("");
  const [previewTitle, setPreviewTitle] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/subscribers/${encodeURIComponent(token)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Subscriber not found");
      setSubscriber(data.subscriber);
      setRuns(data.runs || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load subscription");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateStatus = async (status: "active" | "paused" | "unsubscribed") => {
    setBusyAction(status);
    setNotice(null);
    try {
      const res = await fetch(`/api/subscribers/${encodeURIComponent(token)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed");
      setSubscriber(data.subscriber);
      setNotice(`Subscription status updated to ${status}.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusyAction(null);
    }
  };

  const triggerSample = async (liveEngine: boolean) => {
    setBusyAction(liveEngine ? "live" : "sample");
    setNotice(null);
    try {
      const res = await fetch("/api/digest/send-sample", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, liveEngine }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Send failed");
      if (liveEngine) {
        setNotice(data.message || "Live edition dispatched.");
      } else if (data.emailResult?.status === "sent") {
        setNotice(`Sample edition sent to ${subscriber?.email}!`);
      } else {
        setNotice(data.emailResult?.message || "Sample recorded.");
      }
      loadData();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Send failed");
    } finally {
      setBusyAction(null);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500 dark:bg-[#0b1120]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading your briefing dashboard...
      </div>
    );
  }

  if (error || !subscriber) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-6 text-center dark:bg-[#0b1120]">
        <h1 className="font-editorial text-2xl font-bold text-slate-900 dark:text-white">
          Subscription not found
        </h1>
        <p className="mt-2 text-sm text-slate-500">{error || "This manage link is invalid."}</p>
        <Link
          href="/"
          className="mt-5 rounded-xl bg-blue-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
        >
          Build a New Newsletter
        </Link>
      </div>
    );
  }

  const profile = subscriber.profile_json;
  const assetNames = [...profile.markets.indexes, ...profile.markets.commodities].map(
    (id) => MARKET_ASSETS.find((a) => a.id === id)?.name || id
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#0b1120] dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-900 text-white dark:bg-blue-600">
              <Newspaper className="h-4 w-4" />
            </div>
            <div>
              <p className="text-[11px] font-bold tracking-widest text-blue-700 uppercase dark:text-blue-400">
                Subscriber Dashboard
              </p>
              <h1 className="font-editorial text-xl font-bold text-slate-900 dark:text-white">
                {subscriber.newsletter_title}
              </h1>
            </div>
          </div>
          <Link
            href="/"
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Home
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
        {notice && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-200">
            {notice}
          </div>
        )}

        {/* Status & Quick Actions */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold text-slate-900 dark:text-white">
                  {subscriber.name}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                    subscriber.status === "active"
                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                      : subscriber.status === "paused"
                      ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                      : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-400"
                  }`}
                >
                  {subscriber.status}
                </span>
              </div>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-500 dark:text-slate-400">
                <Mail className="h-3.5 w-3.5" />
                {subscriber.email} · {profile.delivery.weekdays_only ? "US trading days" : "Daily"} at{" "}
                {profile.delivery.time_et} ET
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Link
                href={`/?editToken=${encodeURIComponent(token)}`}
                className="flex items-center gap-1.5 rounded-xl bg-blue-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                Edit via AI Chat
              </Link>
              <button
                type="button"
                onClick={() => triggerSample(false)}
                disabled={busyAction !== null}
                className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {busyAction === "sample" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                Send Sample
              </button>
              {subscriber.status === "active" ? (
                <button
                  type="button"
                  onClick={() => updateStatus("paused")}
                  disabled={busyAction !== null}
                  className="flex items-center gap-1.5 rounded-xl border border-amber-200 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-50 dark:border-amber-900 dark:text-amber-300 dark:hover:bg-amber-950/40"
                >
                  <PauseCircle className="h-3.5 w-3.5" />
                  Pause
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => updateStatus("active")}
                  disabled={busyAction !== null}
                  className="flex items-center gap-1.5 rounded-xl border border-emerald-200 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 dark:border-emerald-900 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                >
                  <PlayCircle className="h-3.5 w-3.5" />
                  Resume
                </button>
              )}
              {subscriber.status !== "unsubscribed" && (
                <button
                  type="button"
                  onClick={() => updateStatus("unsubscribed")}
                  disabled={busyAction !== null}
                  className="flex items-center gap-1.5 rounded-xl border border-red-200 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-300 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Unsubscribe
                </button>
              )}
            </div>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60">
              <h2 className="mb-3 text-xs font-bold tracking-wider text-slate-500 uppercase">
                Topic Weightings
              </h2>
              <div className="space-y-2.5">
                {profile.topics.map((t) => (
                  <div key={t.name}>
                    <div className="mb-1 flex justify-between text-xs font-semibold">
                      <span>{t.name}</span>
                      <span className="font-mono text-blue-700 dark:text-blue-400">
                        {Math.round(t.weight * 100)}%
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                      <div
                        className="h-full bg-blue-800 dark:bg-blue-500"
                        style={{ width: `${Math.round(t.weight * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 rounded-xl bg-slate-50 p-4 text-xs dark:bg-slate-800/60">
              <h2 className="text-xs font-bold tracking-wider text-slate-500 uppercase">
                Editorial Settings
              </h2>
              <p>
                <strong>Geography:</strong> {Math.round(profile.geography.us * 100)}% Domestic (US) /{" "}
                {Math.round(profile.geography.global * 100)}% Global
              </p>
              <p>
                <strong>Format:</strong> ~{profile.format.target_read_minutes} min read ({profile.format.stories.max}{" "}
                top stories)
              </p>
              <p>
                <strong>Tracked Markets:</strong> {assetNames.length ? assetNames.join(", ") : "None"}
              </p>
              {profile.sports.teams.length > 0 && (
                <p>
                  <strong>Sports Teams:</strong> {profile.sports.teams.join(", ")}
                </p>
              )}
              {profile.misc_topics.length > 0 && (
                <p>
                  <strong>Culture Beats:</strong> {profile.misc_topics.map((m) => m.name).join(", ")}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Past Issues */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-editorial text-lg font-bold text-slate-900 dark:text-white">
              Recent Editions
            </h2>
            <span className="text-xs text-slate-500">{runs.length} recorded</span>
          </div>
          {runs.length === 0 ? (
            <p className="text-sm text-slate-500">
              No editions delivered yet. Click <strong>Send Sample</strong> above to test inbox delivery right now, or wait for the next scheduled morning run.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {runs.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      {r.subject}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {new Date(r.created_at).toLocaleString()} · {r.status} · {r.word_count} words
                    </p>
                  </div>
                  {r.html_content && (
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewTitle(r.subject);
                        setPreviewHtml(r.html_content || "");
                        setPreviewOpen(true);
                      }}
                      className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Read Issue
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      <EmailPreviewModal
        open={previewOpen}
        html={previewHtml}
        loading={false}
        title={previewTitle}
        onClose={() => setPreviewOpen(false)}
      />
    </div>
  );
}
