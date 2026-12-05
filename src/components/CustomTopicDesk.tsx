"use client";

import { useCallback, useRef, useState } from "react";
import { ArrowRight, Check, Loader2, X } from "lucide-react";
import { MISC_CATALOG, TOPIC_CATALOG, normalizeProfile } from "@/lib/catalog";
import type { ChatMessage, ChatTurnResponse, NewsletterProfile } from "@/lib/types";

interface CustomTopicDeskProps {
  profile: NewsletterProfile;
  onUpdateProfile: (profile: NewsletterProfile) => void;
}

const STANDARD_TOPIC_SET = new Set(TOPIC_CATALOG.map((t) => t.name.toLowerCase()));
const STANDARD_MISC_SET = new Set(MISC_CATALOG.map((m) => m.name.toLowerCase()));

const EXAMPLE_PROMPTS = [
  "Houston commercial real estate",
  "Global maritime shipping & freight rates",
  "Luxury watches & auction markets",
  "Texas college football recruiting & NIL",
];

const INITIAL_ASSISTANT_MSG: ChatMessage = {
  id: "custom-intro",
  role: "assistant",
  content:
    "Describe any unlisted beat, niche industry, region, or company you want added. I'll ask one or two quick follow-ups on qualifying signals, exclusions, and key entities so coverage stays factual and high-signal.",
  timestamp: "",
};

export function CustomTopicDesk({
  profile,
  onUpdateProfile,
}: CustomTopicDeskProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([INITIAL_ASSISTANT_MSG]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [lockedNotice, setLockedNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const customMainTopics = profile.topics.filter(
    (t) => !STANDARD_TOPIC_SET.has(t.name.toLowerCase())
  );
  const customCornerTopics = profile.misc_topics.filter(
    (m) => !STANDARD_MISC_SET.has(m.name.toLowerCase())
  );

  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || sending) return;

      const userMsg: ChatMessage = {
        id: `cu-${Date.now()}`,
        role: "user",
        content: trimmed,
        timestamp: new Date().toISOString(),
      };
      const nextMessages = [...messages, userMsg];
      setMessages(nextMessages);
      setInput("");
      setSending(true);
      setLockedNotice(null);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: nextMessages,
            profile,
            focusMode: "custom_topic",
          }),
        });
        const data = (await res.json()) as ChatTurnResponse & { error?: string };
        if (!res.ok || data.error) {
          throw new Error(data.error || "Could not reach editorial desk.");
        }

        const assistantMsg: ChatMessage = {
          id: `ca-${Date.now()}`,
          role: "assistant",
          content: data.reply,
          quickReplies: data.quickReplies,
          timestamp: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, assistantMsg]);
        onUpdateProfile(data.profile);

        if (data.stage === "ready" || data.readyToActivate) {
          setLockedNotice("Custom topic added to your briefing.");
        }
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          {
            id: `cerr-${Date.now()}`,
            role: "assistant",
            content: `Connection issue (${err instanceof Error ? err.message : "network error"}). Try sending that again.`,
            timestamp: new Date().toISOString(),
          },
        ]);
      } finally {
        setSending(false);
        setTimeout(() => inputRef.current?.focus(), 50);
      }
    },
    [messages, profile, sending, onUpdateProfile]
  );

  const removeCustomMain = (name: string) => {
    const remaining = profile.topics.filter((t) => t.name !== name);
    if (remaining.length === 0) return;
    onUpdateProfile(normalizeProfile({ ...profile, topics: remaining }));
  };

  const removeCustomCorner = (name: string) => {
    onUpdateProfile(
      normalizeProfile({
        ...profile,
        misc_topics: profile.misc_topics.filter((m) => m.name !== name),
      })
    );
  };

  const startAnotherTopic = () => {
    setMessages([INITIAL_ASSISTANT_MSG]);
    setLockedNotice(null);
    setTimeout(() => inputRef.current?.focus(), 40);
  };

  const lastMsg = messages[messages.length - 1];
  const hasConversationStarted = messages.length > 1;

  return (
    <div className="space-y-4">
      {/* Already added custom topics */}
      {(customMainTopics.length > 0 || customCornerTopics.length > 0) && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-[#737373] dark:text-[#A3A3A3]">
            Added Custom Topics
          </p>
          <div className="space-y-2">
            {customMainTopics.map((topic) => (
              <div
                key={`main-${topic.name}`}
                className="flex items-start justify-between gap-3 rounded-lg border border-[#111111] bg-[#FAFAFA] p-3.5 dark:border-[#FAFAFA] dark:bg-[#141414]"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
                      {topic.name}
                    </span>
                    <span className="rounded bg-[#111111] px-1.5 py-0.5 text-[10px] font-medium text-white dark:bg-[#FAFAFA] dark:text-[#0A0A0A] tabular-nums">
                      Main section · {Math.round(topic.weight * 100)}%
                    </span>
                  </div>
                  {topic.focus[0] && (
                    <p className="text-xs leading-relaxed text-[#525252] dark:text-[#A3A3A3]">
                      {topic.focus[0]}
                    </p>
                  )}
                  {topic.search_terms && topic.search_terms.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {topic.search_terms.map((term) => (
                        <span
                          key={term}
                          className="rounded border border-[#E5E5E5] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#525252] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#A3A3A3]"
                        >
                          {term}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => removeCustomMain(topic.name)}
                  className="shrink-0 rounded-md p-1 text-[#737373] hover:bg-[#E5E5E5] hover:text-[#111111] dark:hover:bg-[#262626] dark:hover:text-white"
                  aria-label={`Remove ${topic.name}`}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}

            {customCornerTopics.map((misc) => (
              <div
                key={`corner-${misc.name}`}
                className="flex items-start justify-between gap-3 rounded-lg border border-[#111111] bg-[#FAFAFA] p-3.5 dark:border-[#FAFAFA] dark:bg-[#141414]"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#111111] dark:text-[#FAFAFA]">
                      {misc.name}
                    </span>
                    <span className="rounded border border-[#D4D4D4] px-1.5 py-0.5 text-[10px] font-medium text-[#525252] dark:border-[#404040] dark:text-[#D4D4D4]">
                      Corner beat · high bar
                    </span>
                  </div>
                  {misc.focus[0] && (
                    <p className="text-xs leading-relaxed text-[#525252] dark:text-[#A3A3A3]">
                      {misc.focus[0]}
                    </p>
                  )}
                  {misc.search_terms && misc.search_terms.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {misc.search_terms.map((term) => (
                        <span
                          key={term}
                          className="rounded border border-[#E5E5E5] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#525252] dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#A3A3A3]"
                        >
                          {term}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => removeCustomCorner(misc.name)}
                  className="shrink-0 rounded-md p-1 text-[#737373] hover:bg-[#E5E5E5] hover:text-[#111111] dark:hover:bg-[#262626] dark:hover:text-white"
                  aria-label={`Remove ${misc.name}`}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Editorial Intake Card */}
      <div className="overflow-hidden rounded-lg border border-[#E5E5E5] bg-white dark:border-[#262626] dark:bg-[#111111]">
        <div className="flex items-center justify-between border-b border-[#EFEFEF] bg-[#FAFAFA] px-4 py-2.5 dark:border-[#222222] dark:bg-[#161616]">
          <span className="text-xs font-semibold text-[#111111] dark:text-[#FAFAFA]">
            Editorial Scope Desk
          </span>
          {hasConversationStarted && (
            <button
              type="button"
              onClick={startAnotherTopic}
              className="text-xs font-medium text-[#737373] hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
            >
              Add another topic
            </button>
          )}
        </div>

        {/* Messages */}
        <div className="max-h-[340px] space-y-3.5 overflow-y-auto px-4 py-4">
          {messages.map((msg) => {
            const isUser = msg.role === "user";
            return (
              <div
                key={msg.id}
                className={isUser ? "flex justify-end" : "flex justify-start"}
              >
                {isUser ? (
                  <div className="max-w-[86%] rounded-lg bg-[#111111] px-3.5 py-2 text-sm leading-relaxed text-white dark:bg-[#262626] dark:text-[#FAFAFA]">
                    {msg.content}
                  </div>
                ) : (
                  <div className="max-w-[94%] rounded-lg border border-[#EFEFEF] bg-[#FAFAFA] px-3.5 py-2.5 text-sm leading-relaxed text-[#262626] dark:border-[#262626] dark:bg-[#161616] dark:text-[#E5E5E5]">
                    {msg.content}
                  </div>
                )}
              </div>
            );
          })}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-[#737373] dark:text-[#A3A3A3]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Evaluating editorial scope...</span>
            </div>
          )}

          {lockedNotice && !sending && (
            <div className="flex items-center gap-2 rounded-md border border-[#D4D4D4] bg-[#FAFAFA] px-3 py-2 text-xs font-medium text-[#111111] dark:border-[#333333] dark:bg-[#1A1A1A] dark:text-[#FAFAFA]">
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span>{lockedNotice}</span>
            </div>
          )}
        </div>

        {/* Starter examples before first turn OR follow-up quick replies */}
        {!sending && !hasConversationStarted && (
          <div className="border-t border-[#F0F0F0] px-4 py-3 dark:border-[#1F1F1F]">
            <p className="mb-2 text-[11px] font-medium text-[#737373] dark:text-[#A3A3A3]">
              Examples
            </p>
            <div className="flex flex-wrap gap-1.5">
              {EXAMPLE_PROMPTS.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => sendMessage(example)}
                  className="rounded-md border border-[#E5E5E5] bg-white px-2.5 py-1.5 text-left text-xs text-[#404040] transition-colors hover:border-[#111111] hover:text-[#111111] dark:border-[#2E2E2E] dark:bg-[#181818] dark:text-[#D4D4D4] dark:hover:border-[#FAFAFA] dark:hover:text-white"
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
        )}

        {!sending &&
          hasConversationStarted &&
          lastMsg?.role === "assistant" &&
          lastMsg.quickReplies &&
          lastMsg.quickReplies.length > 0 && (
            <div className="border-t border-[#F0F0F0] px-4 py-3 dark:border-[#1F1F1F]">
              <div className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap">
                {lastMsg.quickReplies.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => sendMessage(chip)}
                    className="rounded-md border border-[#D4D4D4] bg-white px-3 py-2 text-left text-xs font-medium text-[#111111] transition-colors hover:border-[#111111] hover:bg-[#F5F5F5] dark:border-[#3A3A3A] dark:bg-[#181818] dark:text-[#E5E5E5] dark:hover:border-[#FAFAFA] dark:hover:bg-[#222222]"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          )}

        {/* Soft Translucent Gray Input Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="flex items-center gap-2 border-t border-[#E5E5E5] bg-white p-3 dark:border-[#262626] dark:bg-[#111111]"
        >
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              hasConversationStarted
                ? "Reply with specifics, exclusions, or sources..."
                : "Type a custom topic (e.g. Austin commercial real estate)..."
            }
            className="h-10 flex-1 rounded-md border border-[#D4D4D4] bg-neutral-100/75 px-3 text-[16px] sm:text-sm text-[#111111] caret-[#111111] placeholder:text-[#737373] focus:border-[#111111] focus:bg-neutral-100 focus:outline-none dark:border-[#333333] dark:bg-neutral-900/75 dark:text-[#FAFAFA] dark:caret-[#FAFAFA] dark:placeholder:text-[#737373] dark:focus:border-[#FAFAFA] dark:focus:bg-neutral-900"
          />
          <button
            type="submit"
            disabled={!input.trim() || sending}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-md bg-[#111111] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#262626] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#FAFAFA] dark:text-[#0A0A0A] dark:hover:bg-[#E5E5E5]"
          >
            {sending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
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
  );
}
