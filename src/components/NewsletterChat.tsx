"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowRight, Loader2 } from "lucide-react";
import { createDefaultProfile } from "@/lib/catalog";
import type {
  ChatMessage,
  ChatTurnResponse,
  InterviewStage,
  NewsletterProfile,
} from "@/lib/types";
import { BlueprintSheet } from "./BlueprintSheet";
import { BrandCrest } from "./BrandCrest";
import { DeployRepoCard } from "./DeployRepoCard";
import { EmailPreviewModal } from "./EmailPreviewModal";
import { SiteFooter } from "./SiteFooter";
import { ThemeToggle } from "./ThemeToggle";

const DRAFT_STORAGE_KEY = "briefing_studio_chat_draft_v1";

const STAGES: { key: InterviewStage; num: string; label: string }[] = [
  { key: "topics", num: "1", label: "Topics" },
  { key: "weights_geo", num: "2", label: "Weights & Region" },
  { key: "markets", num: "3", label: "Markets" },
  { key: "misc_sports", num: "4", label: "Sports & Culture" },
  { key: "custom_topic", num: "5", label: "Custom Topic" },
  { key: "delivery_contact", num: "6", label: "Email & Repo" },
];

const INITIAL_MESSAGE: ChatMessage = {
  id: "welcome-1",
  role: "assistant",
  content:
    "Six short questions to configure your daily briefing. Once finished, you can deploy it straight into a private GitHub repository under your account that emails you automatically.\n\nFirst: outside of general financial markets, which sectors or topics do you want to follow? (Energy, Tech/AI, Healthcare, Defense, Consumer, Financial Services/Fintech, Real Estate, Industrials, Geopolitics, Crypto, Climate—or anything custom.)",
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
  const deployRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Restore saved chat & profile automatically after GitHub OAuth redirect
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
    if (messages.length > 1 || sending) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, sending]);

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
          throw new Error(data.error || "Could not reach the editor.");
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
            content: `Connection error (${err instanceof Error ? err.message : "network issue"}). Please resend your last reply.`,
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

  const openDeployPanel = () => {
    setReadyToActivate(true);
    setTimeout(() => {
      deployRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  };

  const handleReset = () => {
    setMessages([INITIAL_MESSAGE]);
    setProfile(createDefaultProfile());
    setStage("topics");
    setReadyToActivate(false);
    setChatMode(null);
    setFallbackReason(null);
    try {
      sessionStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const currentStageIdx =
    stage === "ready" ? STAGES.length : STAGES.findIndex((s) => s.key === stage);
  const lastMsg = messages[messages.length - 1];
  const showDeploy = readyToActivate || stage === "ready" || Boolean(githubConnected);

  return (
    <div className="flex min-h-screen flex-col bg-white text-[#0F172A] dark:bg-[#0B1120] dark:text-[#F8FAFC] transition-colors">
      {/* Centered Branded Editorial Masthead */}
      <header className="border-b border-[#E2E8F0] bg-white dark:border-[#1F2937] dark:bg-[#0B1120]">
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <div className="relative pt-5 pb-3.5 text-center">
            {/* Top-right Light/Dark Mode Toggle */}
            <div className="flex justify-end sm:absolute sm:right-0 sm:top-4 mb-2 sm:mb-0">
              <ThemeToggle />
            </div>

            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              className="inline-flex flex-col items-center gap-1.5"
              aria-label="Briefing Studio Home"
            >
              <BrandCrest width={52} height={38} />
              <span className="font-serif text-3xl sm:text-[38px] font-bold leading-none uppercase tracking-[0.14em] pl-[0.14em] text-[#1E3A8A] dark:text-[#93C5FD]">
                BRIEFING STUDIO
              </span>
            </button>
          </div>

          {/* Centered Editorial Action Bar */}
          <nav className="border-t border-[#DBEAFE] dark:border-[#1E3A8A]/60 pt-2.5 pb-3 flex flex-wrap items-center justify-center gap-x-7 gap-y-2 text-sm">
            <span className="font-semibold text-[#1D4ED8] dark:text-[#60A5FA] border-b-2 border-[#2563EB] dark:border-[#60A5FA] pb-1">
              Interview
            </span>
            <button
              type="button"
              onClick={() => setBlueprintOpen(true)}
              className="text-[#475569] hover:text-[#1D4ED8] dark:text-[#CBD5E1] dark:hover:text-[#93C5FD] border-b-2 border-transparent pb-1 transition-colors tabular-nums"
            >
              Blueprint ({profile.topics.length})
            </button>
            <button
              type="button"
              onClick={openPreview}
              className="text-[#475569] hover:text-[#1D4ED8] dark:text-[#CBD5E1] dark:hover:text-[#93C5FD] border-b-2 border-transparent pb-1 transition-colors"
            >
              Email Preview
            </button>
            <button
              type="button"
              onClick={openDeployPanel}
              className={`border-b-2 pb-1 transition-colors ${
                showDeploy
                  ? "font-semibold text-[#1E3A8A] border-[#1E3A8A] dark:text-[#93C5FD] dark:border-[#60A5FA]"
                  : "text-[#475569] hover:text-[#1D4ED8] dark:text-[#CBD5E1] dark:hover:text-[#93C5FD] border-transparent"
              }`}
            >
              Deploy to GitHub
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white border-b-2 border-transparent pb-1 transition-colors"
            >
              Start Over
            </button>
          </nav>
        </div>
      </header>

      {/* Numbered 6-Step Editorial Rule */}
      <div className="border-b border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1F2937] dark:bg-[#111827]">
        <div className="mx-auto max-w-4xl px-4 py-2.5 sm:px-6">
          <ol className="grid grid-cols-6 gap-2 text-center">
            {STAGES.map((s, idx) => {
              const done = idx < currentStageIdx;
              const active = idx === currentStageIdx;
              return (
                <li
                  key={s.key}
                  className={`border-b-2 pb-1.5 text-xs transition-colors ${
                    done
                      ? "border-[#1E3A8A] text-[#1E3A8A] dark:border-[#60A5FA] dark:text-[#93C5FD] font-semibold"
                      : active
                      ? "border-[#2563EB] text-[#0F172A] dark:border-[#3B82F6] dark:text-white font-semibold"
                      : "border-[#E2E8F0] text-[#64748B] dark:border-[#1F2937] dark:text-[#64748B]"
                  }`}
                >
                  <span className="tabular-nums">{s.num}.</span>{" "}
                  <span className="hidden md:inline">{s.label}</span>
                </li>
              );
            })}
          </ol>
        </div>
      </div>

      {/* Interview Body + Docked Composer (always sits cleanly ABOVE SiteFooter) */}
      <div className="flex flex-1 flex-col">
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pt-8 pb-10 sm:px-6">
          {chatMode === "fallback" && (
            <div className="mb-6 rounded-sm border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-2.5 text-xs text-[#1E3A8A] dark:border-[#1E3A8A] dark:bg-[#172554]/70 dark:text-[#BFDBFE]">
              {fallbackReason === "api_error" ? (
                <>
                  <strong>Gemini temporarily busy:</strong> Guided mode handled this reply. Your next message will automatically retry Gemini.
                </>
              ) : (
                <>
                  <strong>Guided Mode:</strong> Set <code className="font-mono">GEMINI_API_KEY</code> in your environment for full conversational editing. You can still finish the survey and generate your repository below.
                </>
              )}
            </div>
          )}

          <div className="divide-y divide-[#E2E8F0] dark:divide-[#1F2937]">
            {messages.map((msg) => {
              const isUser = msg.role === "user";
              return (
                <div
                  key={msg.id}
                  className={`py-5 first:pt-0 ${isUser ? "flex justify-end" : ""}`}
                >
                  {isUser ? (
                    <div className="max-w-[85%] rounded-sm bg-[#1E3A8A] px-4 py-3 text-white sm:max-w-[78%]">
                      <div className="mb-1 text-[10px] font-bold tracking-[0.14em] uppercase text-[#BFDBFE]">
                        You
                      </div>
                      <div className="whitespace-pre-wrap text-[15px] leading-relaxed">
                        {msg.content}
                      </div>
                    </div>
                  ) : (
                    <div className="border-l-2 border-[#1E3A8A] dark:border-[#60A5FA] pl-4">
                      <div className="mb-1.5 text-[10px] font-bold tracking-[0.14em] uppercase text-[#1E3A8A] dark:text-[#93C5FD]">
                        Desk Editor
                      </div>
                      <div className="whitespace-pre-wrap text-[16px] leading-[1.68] text-[#0F172A] dark:text-[#E2E8F0]">
                        {msg.content}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {sending && (
              <div className="py-5">
                <div className="flex items-center gap-2 border-l-2 border-[#CBD5E1] dark:border-[#334155] pl-4 text-sm text-[#64748B] dark:text-[#94A3B8]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1D4ED8] dark:text-[#60A5FA]" />
                  Drafting follow-up...
                </div>
              </div>
            )}
          </div>

          {/* Outlined Editorial Quick-Reply Options */}
          {!sending &&
            lastMsg?.role === "assistant" &&
            lastMsg.quickReplies &&
            lastMsg.quickReplies.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {lastMsg.quickReplies.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => sendMessage(chip)}
                    className="rounded-sm border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1E3A8A] transition-colors hover:border-[#2563EB] hover:bg-[#EFF6FF] dark:border-[#334155] dark:bg-[#111827] dark:text-[#93C5FD] dark:hover:border-[#60A5FA] dark:hover:bg-[#1E293B]"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}

          {/* GitHub Repository Provisioning Panel */}
          {showDeploy && (
            <div ref={deployRef} className="mt-8">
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
            </div>
          )}

          <div ref={bottomRef} />
        </main>

        {/* Sticky Editorial Composer — sits cleanly on top of the bottom footer banner */}
        <div className="sticky bottom-0 z-20 border-t border-[#DBEAFE] bg-white dark:border-[#1E3A8A]/70 dark:bg-[#0B1120]">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="mx-auto flex max-w-3xl items-end gap-2.5 px-4 py-3.5 sm:px-6"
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
              placeholder="Write your reply here (topics, weights, markets, custom beat, or email)..."
              className="max-h-32 min-h-[46px] flex-1 resize-none rounded-sm border border-[#1E3A8A] bg-[#1E3A8A] px-3.5 py-2.5 text-[15px] text-white caret-white placeholder:text-[#BFDBFE] focus:border-[#2563EB] focus:bg-[#1E3A8A] focus:outline-none dark:border-[#3B82F6]/70"
            />
            <button
              type="submit"
              disabled={!input.trim() || sending}
              className="flex h-[46px] shrink-0 items-center gap-1.5 rounded-sm border border-[#1E3A8A] bg-white px-4 text-sm font-semibold text-[#1E3A8A] transition-colors hover:bg-[#EFF6FF] hover:border-[#2563EB] disabled:border-[#CBD5E1] disabled:bg-[#F8FAFC] disabled:text-[#94A3B8] disabled:cursor-not-allowed dark:border-[#60A5FA] dark:bg-[#111827] dark:text-[#93C5FD] dark:hover:bg-[#1E293B] dark:disabled:border-[#1F2937] dark:disabled:bg-[#111827] dark:disabled:text-[#475569]"
              aria-label="Send reply"
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <span>Send</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </form>
        </div>
      </div>

      <SiteFooter />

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
