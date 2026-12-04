"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowUp,
  Eye,
  FileText,
  Loader2,
  Newspaper,
  Rocket,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { createDefaultProfile } from "@/lib/catalog";
import type {
  ChatMessage,
  ChatTurnResponse,
  InterviewStage,
  NewsletterProfile,
} from "@/lib/types";
import { BlueprintSheet } from "./BlueprintSheet";
import { DeployRepoCard } from "./DeployRepoCard";
import { EmailPreviewModal } from "./EmailPreviewModal";

const DRAFT_STORAGE_KEY = "briefing_studio_chat_draft_v1";

const STAGES: { key: InterviewStage; label: string }[] = [
  { key: "topics", label: "Topics" },
  { key: "weights_geo", label: "Weights & Region" },
  { key: "markets", label: "Markets" },
  { key: "misc_sports", label: "Sports & Culture" },
  { key: "delivery_contact", label: "Email & Deploy" },
];

const INITIAL_MESSAGE: ChatMessage = {
  id: "welcome-1",
  role: "assistant",
  content:
    "Welcome! I'm your personal newsletter editor. In a few quick questions, I'll design a crisp, fact-checked daily briefing tailored to your exact topics, weightings, markets, and interests—then generate your very own private GitHub repository that emails you automatically every morning.\n\nFirst up: outside of general financial markets, what sectors or topics do you want to follow? (For example: Energy, Tech/AI, Healthcare, Defense, Consumer, Financial Services/Fintech, Real Estate, Industrials, Geopolitics, Crypto, Climate—or anything custom.)",
  quickReplies: [
    "Markets, Tech/AI & Energy",
    "Markets, Healthcare & Fintech",
    "Defense, Geopolitics & Energy",
    "Consumer, Tech/AI & Crypto",
  ],
  timestamp: "",
};

export function NewsletterChat() {
  const searchParams = useSearchParams();
  const githubConnected = searchParams.get("githubConnected");
  const githubError = searchParams.get("githubError");

  const [messages, setMessages] = useState<ChatMessage[]>([INITIAL_MESSAGE]);
  const [profile, setProfile] = useState<NewsletterProfile>(() => createDefaultProfile());
  const [stage, setStage] = useState<InterviewStage>("topics");
  const [readyToActivate, setReadyToActivate] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [chatMode, setChatMode] = useState<"gemini" | "fallback" | null>(null);
  const [fallbackReason, setFallbackReason] = useState<"missing_key" | "api_error" | null>(null);

  const [blueprintOpen, setBlueprintOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Restore saved chat & profile automatically after GitHub OAuth redirect (or page reload)
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved) as {
        messages?: ChatMessage[];
        profile?: NewsletterProfile;
        stage?: InterviewStage;
        readyToActivate?: boolean;
      };
      if (Array.isArray(parsed.messages) && parsed.messages.length > 0) {
        setMessages(parsed.messages);
      }
      if (parsed.profile) {
        setProfile(parsed.profile);
      }
      if (parsed.stage) {
        setStage(parsed.stage);
      }
      if (typeof parsed.readyToActivate === "boolean") {
        setReadyToActivate(parsed.readyToActivate);
      }
    } catch {
      // ignore storage errors
    }
  }, [githubConnected]);

  const persistDraft = useCallback(() => {
    try {
      sessionStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({ messages, profile, stage, readyToActivate })
      );
    } catch {
      // ignore
    }
  }, [messages, profile, stage, readyToActivate]);

  useEffect(() => {
    if (messages.length > 1) {
      persistDraft();
    }
  }, [messages, profile, stage, readyToActivate, persistDraft]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending, readyToActivate]);

  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || sending) return;

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: "user",
        content: trimmed,
        timestamp: new Date().toISOString(),
      };
      const nextMessages = [...messages, userMsg];
      setMessages(nextMessages);
      setInput("");
      setSending(true);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: nextMessages,
            profile,
          }),
        });
        const data = (await res.json()) as ChatTurnResponse & { error?: string };
        if (!res.ok || data.error) {
          throw new Error(data.error || "Could not reach the AI editor.");
        }

        const assistantMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: data.reply,
          quickReplies: data.quickReplies,
          timestamp: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, assistantMsg]);
        setProfile(data.profile);
        setStage(data.stage);
        setReadyToActivate(data.readyToActivate);
        setChatMode(data.mode);
        setFallbackReason(data.fallbackReason || null);
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: "assistant",
            content: `Sorry—I hit a quick snag (${err instanceof Error ? err.message : "network error"}). Please try sending that again.`,
            timestamp: new Date().toISOString(),
          },
        ]);
      } finally {
        setSending(false);
        setTimeout(() => inputRef.current?.focus(), 60);
      }
    },
    [messages, profile, sending]
  );

  const openPreview = useCallback(async () => {
    setPreviewOpen(true);
    setPreviewLoading(true);
    try {
      const res = await fetch("/api/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile }),
      });
      const data = await res.json();
      setPreviewHtml(data.html || "");
    } catch {
      setPreviewHtml("<p style='padding:24px'>Unable to load preview.</p>");
    } finally {
      setPreviewLoading(false);
    }
  }, [profile]);

  const handleReset = () => {
    setMessages([INITIAL_MESSAGE]);
    setProfile(createDefaultProfile());
    setStage("topics");
    setReadyToActivate(false);
    try {
      sessionStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const currentStageIdx =
    stage === "ready" ? STAGES.length : STAGES.findIndex((s) => s.key === stage);
  const lastMsg = messages[messages.length - 1];

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-[#0b1120] dark:text-slate-100">
      {/* Editorial Masthead */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-900 text-white shadow-xs dark:bg-blue-600">
              <Newspaper className="h-4 w-4" />
            </div>
            <div>
              <h1 className="font-editorial text-lg leading-tight font-bold tracking-tight text-slate-900 dark:text-white">
                Briefing Studio
              </h1>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Build &amp; Deploy Your Own GitHub Newsletter
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setBlueprintOpen(true)}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:text-blue-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500"
            >
              <FileText className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
              <span className="hidden sm:inline">Blueprint</span>
              <span className="rounded-full bg-blue-100 px-1.5 py-0.2 text-[10px] font-bold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                {profile.topics.length}
              </span>
            </button>

            <button
              type="button"
              onClick={openPreview}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:text-blue-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500"
            >
              <Eye className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
              <span className="hidden sm:inline">Preview</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setReadyToActivate(true);
                setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 80);
              }}
              className="flex items-center gap-1.5 rounded-lg bg-[#1e3a8a] px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              <Rocket className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Deploy</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              title="Start over"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Subtle Interview Progress Strip */}
        <div className="border-t border-slate-100 bg-slate-50/80 dark:border-slate-800/80 dark:bg-slate-950/40">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-4 py-2 sm:px-6">
            {STAGES.map((s, idx) => {
              const done = idx < currentStageIdx;
              const active = idx === currentStageIdx;
              return (
                <div key={s.key} className="flex flex-1 items-center gap-1.5">
                  <span
                    className={`h-1.5 flex-1 rounded-full transition-all ${
                      done
                        ? "bg-blue-700 dark:bg-blue-500"
                        : active
                        ? "bg-blue-400 dark:bg-blue-400/70"
                        : "bg-slate-200 dark:bg-slate-800"
                    }`}
                  />
                  <span
                    className={`hidden text-[10px] font-semibold tracking-wide uppercase md:inline ${
                      active || done
                        ? "text-blue-900 dark:text-blue-300"
                        : "text-slate-400 dark:text-slate-600"
                    }`}
                  >
                    {s.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Conversational Stream */}
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pt-6 pb-36 sm:px-6">
        {chatMode === "fallback" && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
            {fallbackReason === "api_error" ? (
              <>
                <strong>Gemini temporarily busy:</strong> Using guided mode for this reply while Gemini recovers. Your next message will automatically retry Gemini.
              </>
            ) : (
              <>
                <strong>Local Preview Mode:</strong> Add <code className="font-mono">GEMINI_API_KEY</code> to your environment variables for full Gemini conversational intelligence. Guided mode is active so you can still complete the survey and create your repo.
              </>
            )}
          </div>
        )}

        <div className="space-y-5">
          {messages.map((msg) => {
            const isUser = msg.role === "user";
            return (
              <div
                key={msg.id}
                className={`flex ${isUser ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-4 py-3.5 text-[15px] leading-relaxed shadow-xs sm:max-w-[82%] ${
                    isUser
                      ? "rounded-br-sm bg-blue-900 text-white dark:bg-blue-600"
                      : "rounded-bl-sm border border-slate-200/90 bg-white text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
                  }`}
                >
                  {!isUser && (
                    <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-blue-800 uppercase dark:text-blue-400">
                      <Sparkles className="h-3 w-3" />
                      Briefing Editor
                    </div>
                  )}
                  <div className="whitespace-pre-wrap">{msg.content}</div>
                </div>
              </div>
            );
          })}

          {sending && (
            <div className="flex justify-start">
              <div className="flex items-center gap-2 rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500 shadow-xs dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-blue-700 dark:text-blue-400" />
                Tailoring your briefing...
              </div>
            </div>
          )}

          {/* Quick-reply suggestion chips */}
          {!sending && lastMsg?.role === "assistant" && lastMsg.quickReplies && lastMsg.quickReplies.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {lastMsg.quickReplies.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => sendMessage(chip)}
                  className="rounded-full border border-blue-200 bg-white px-3.5 py-1.5 text-xs font-medium text-blue-900 shadow-2xs transition hover:border-blue-400 hover:bg-blue-50 dark:border-blue-800/70 dark:bg-slate-900 dark:text-blue-200 dark:hover:border-blue-500 dark:hover:bg-blue-950/60"
                >
                  {chip}
                </button>
              ))}
            </div>
          )}

          {/* GitHub Repository Provisioning Card */}
          {(readyToActivate || stage === "ready" || Boolean(githubConnected)) && (
            <DeployRepoCard
              profile={profile}
              onUpdateEmail={(email) =>
                setProfile((prev) => ({
                  ...prev,
                  user: { ...prev.user, email },
                }))
              }
              onOpenPreview={openPreview}
              onBeforeOAuthRedirect={persistDraft}
              oauthError={githubError}
            />
          )}

          <div ref={bottomRef} />
        </div>
      </main>

      {/* Fixed Bottom Chat Composer */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="mx-auto flex max-w-3xl items-end gap-2.5 px-4 py-3 sm:px-6"
        >
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendMessage(input);
              }
            }}
            placeholder="Tell your editor what you want in your newsletter..."
            className="max-h-32 min-h-[46px] flex-1 resize-none rounded-xl border border-blue-700/60 bg-[#1e3a8a] px-3.5 py-2.5 text-sm text-white caret-white placeholder:text-blue-200/75 focus:border-blue-400 focus:bg-[#1e3a8a] focus:ring-2 focus:ring-blue-400/30 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || sending}
            className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-xl bg-blue-900 text-white shadow-xs transition hover:bg-blue-800 disabled:opacity-40 dark:bg-blue-600 dark:hover:bg-blue-500"
            aria-label="Send message"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
          </button>
        </form>
      </div>

      {/* Drawers & Modals */}
      <BlueprintSheet
        open={blueprintOpen}
        profile={profile}
        onClose={() => setBlueprintOpen(false)}
        onOpenPreview={openPreview}
      />
      <EmailPreviewModal
        open={previewOpen}
        html={previewHtml}
        loading={previewLoading}
        title={profile.newsletter_title}
        onClose={() => setPreviewOpen(false)}
      />
    </div>
  );
}
