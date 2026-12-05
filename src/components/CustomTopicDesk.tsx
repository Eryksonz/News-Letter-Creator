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

const EXAMPLES = [
  "Houston commercial real estate",
  "Maritime shipping rates",
  "Luxury watches",
  "Texas college football",
];

export function CustomTopicDesk({
  profile,
  onUpdateProfile,
}: CustomTopicDeskProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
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
          setLockedNotice("Added to your briefing.");
        }
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          {
            id: `cerr-${Date.now()}`,
            role: "assistant",
            content: `Connection issue (${err instanceof Error ? err.message : "network error"}). Try again.`,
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

  const resetThread = () => {
    setMessages([]);
    setLockedNotice(null);
    setTimeout(() => inputRef.current?.focus(), 40);
  };

  const lastMsg = messages[messages.length - 1];
  const hasStarted = messages.length > 0;

  return (
    <div className="space-y-6">
      {/* Added custom topics as clean minimal pills */}
      {(customMainTopics.length > 0 || customCornerTopics.length > 0) && (
        <div className="flex flex-wrap gap-2">
          {customMainTopics.map((topic) => (
            <span
              key={`main-${topic.name}`}
              className="inline-flex items-center gap-2 rounded-full border border-[#D4D4D4] bg-[#E5E5E5] px-3.5 py-1.5 text-xs font-medium text-[#111111] dark:border-[#D4D4D4] dark:bg-[#D4D4D4] dark:text-[#111111]"
            >
              <span>
                {topic.name} · {Math.round(topic.weight * 100)}%
              </span>
              <button
                type="button"
                onClick={() => removeCustomMain(topic.name)}
                aria-label={`Remove ${topic.name}`}
                className="opacity-70 hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
          {customCornerTopics.map((misc) => (
            <span
              key={`corner-${misc.name}`}
              className="inline-flex items-center gap-2 rounded-full border border-[#D4D4D4] bg-[#E5E5E5] px-3.5 py-1.5 text-xs font-medium text-[#111111] dark:border-[#D4D4D4] dark:bg-[#D4D4D4] dark:text-[#111111]"
            >
              <span>{misc.name}</span>
              <button
                type="button"
                onClick={() => removeCustomCorner(misc.name)}
                aria-label={`Remove ${misc.name}`}
                className="opacity-70 hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Clean Anthropic-style open conversation (no outer box) */}
      {hasStarted && (
        <div className="space-y-4">
          {messages.map((msg) => {
            const isUser = msg.role === "user";
            return (
              <div
                key={msg.id}
                className={isUser ? "flex justify-end" : "flex justify-start"}
              >
                {isUser ? (
                  <p className="max-w-[85%] rounded-2xl bg-[#111111] px-4 py-2 text-sm text-white dark:bg-[#262626] dark:text-[#FAFAFA]">
                    {msg.content}
                  </p>
                ) : (
                  <p className="max-w-[95%] text-sm leading-relaxed text-[#262626] dark:text-[#E5E5E5]">
                    {msg.content}
                  </p>
                )}
              </div>
            );
          })}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-[#737373] dark:text-[#A3A3A3]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Thinking...</span>
            </div>
          )}

          {lockedNotice && !sending && (
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#111111] dark:text-[#FAFAFA]">
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5" />
                {lockedNotice}
              </span>
              <button
                type="button"
                onClick={resetThread}
                className="text-[#737373] underline underline-offset-2 hover:text-[#111111] dark:text-[#A3A3A3] dark:hover:text-white"
              >
                Add another
              </button>
            </div>
          )}
        </div>
      )}

      {/* Follow-up pills or starter examples */}
      {!sending && !hasStarted && (
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => sendMessage(example)}
              className="rounded-full border border-[#E5E5E5] bg-white px-3.5 py-1.5 text-xs text-[#525252] transition-colors hover:border-[#111111] hover:text-[#111111] dark:border-[#262626] dark:bg-transparent dark:text-[#A3A3A3] dark:hover:border-[#FAFAFA] dark:hover:text-white"
            >
              {example}
            </button>
          ))}
        </div>
      )}

      {!sending &&
        hasStarted &&
        lastMsg?.role === "assistant" &&
        lastMsg.quickReplies &&
        lastMsg.quickReplies.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {lastMsg.quickReplies.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => sendMessage(chip)}
                className="rounded-full border border-[#D4D4D4] bg-white px-3.5 py-1.5 text-left text-xs text-[#111111] transition-colors hover:border-[#111111] dark:border-[#333333] dark:bg-transparent dark:text-[#E5E5E5] dark:hover:border-[#FAFAFA]"
              >
                {chip}
              </button>
            ))}
          </div>
        )}

      {/* Single Anthropic-style translucent gray input bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="flex items-center gap-2"
      >
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            hasStarted
              ? "Add details, exclusions, or sources..."
              : "Type any custom topic..."
          }
          className="h-11 flex-1 rounded-full border border-[#D4D4D4] bg-neutral-100/75 px-4 text-[16px] sm:text-sm text-[#111111] caret-[#111111] placeholder:text-[#737373] focus:border-[#111111] focus:bg-neutral-100 focus:outline-none dark:border-[#333333] dark:bg-neutral-900/75 dark:text-[#FAFAFA] dark:caret-[#FAFAFA] dark:placeholder:text-[#737373] dark:focus:border-[#FAFAFA] dark:focus:bg-neutral-900"
        />
        <button
          type="submit"
          disabled={!input.trim() || sending}
          aria-label="Send"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#111111] text-white transition-colors hover:bg-[#262626] disabled:cursor-not-allowed disabled:opacity-35 dark:bg-[#FAFAFA] dark:text-[#0A0A0A] dark:hover:bg-[#E5E5E5]"
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ArrowRight className="h-4 w-4" />
          )}
        </button>
      </form>
    </div>
  );
}
