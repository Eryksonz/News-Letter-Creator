"use client";

import { useMemo, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import {
  resolveSportsTeam,
  searchSportsTeams,
  type SportsTeamEntry,
} from "@/lib/sportsCatalog";

interface SportsTeamPickerProps {
  teams: string[];
  quickTeams: string[];
  onAddTeam: (canonicalName: string) => void;
  onRemoveTeam: (teamName: string) => void;
  variant?: "wizard" | "dashboard";
}

export function SportsTeamPicker({
  teams,
  quickTeams,
  onAddTeam,
  onRemoveTeam,
  variant = "wizard",
}: SportsTeamPickerProps) {
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const blurTimer = useRef<number | null>(null);

  const suggestions = useMemo(
    () => searchSportsTeams(query, teams, 6),
    [query, teams]
  );

  const selectEntry = (entry: SportsTeamEntry) => {
    onAddTeam(entry.name);
    setQuery("");
    setError(null);
    setHighlightIdx(0);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;

    const exact = resolveSportsTeam(trimmed);
    if (exact) {
      if (teams.some((t) => t.toLowerCase() === exact.name.toLowerCase())) {
        setQuery("");
        setError(null);
        return;
      }
      selectEntry(exact);
      return;
    }

    if (suggestions.length > 0 && highlightIdx >= 0 && highlightIdx < suggestions.length) {
      selectEntry(suggestions[highlightIdx]);
      return;
    }

    setError(
      "No matching team found — pick a team from NFL, NBA, MLB, NHL, soccer, WNBA, F1, or college sports."
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && suggestions.length > 0) {
      e.preventDefault();
      setHighlightIdx((i) => (i + 1) % suggestions.length);
    } else if (e.key === "ArrowUp" && suggestions.length > 0) {
      e.preventDefault();
      setHighlightIdx((i) => (i - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === "Escape") {
      setFocused(false);
    }
  };

  const showDropdown = focused && query.trim().length >= 2;
  const isWizard = variant === "wizard";

  return (
    <div className="space-y-3">
      {!isWizard && teams.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {teams.map((team) => (
            <span
              key={team}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-3.5 py-1.5 text-xs font-medium text-white dark:bg-white dark:text-[#0A0A0A]"
            >
              <span>{team}</span>
              <button
                type="button"
                onClick={() => onRemoveTeam(team)}
                aria-label={`Remove ${team}`}
                className="opacity-70 hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="relative">
        <form onSubmit={handleSubmit} className="flex gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setHighlightIdx(0);
              if (error) setError(null);
            }}
            onFocus={() => {
              if (blurTimer.current) window.clearTimeout(blurTimer.current);
              setFocused(true);
            }}
            onBlur={() => {
              blurTimer.current = window.setTimeout(() => setFocused(false), 140);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search NFL, NBA, MLB, NHL, soccer, F1, NCAA teams..."
            autoComplete="off"
            aria-autocomplete="list"
            aria-expanded={showDropdown}
            className={
              isWizard
                ? "h-11 flex-1 rounded-full border border-[#D4D4D4] bg-neutral-100/75 px-4 text-[16px] sm:text-sm text-[#111111] caret-[#111111] placeholder:text-[#737373] transition-colors focus:border-[#111111] focus:bg-neutral-100 focus:outline-none dark:border-[#333333] dark:bg-neutral-900/75 dark:text-[#FAFAFA] dark:caret-[#FAFAFA] dark:placeholder:text-[#737373] dark:focus:border-white dark:focus:bg-neutral-900"
                : "h-10 flex-1 rounded-full border-0 bg-[#F4F4F4] px-4 text-sm text-[#111111] placeholder:text-[#8A8A8A] focus:bg-[#EDEDED] focus:outline-none dark:bg-[#171717] dark:text-[#FAFAFA] dark:placeholder:text-[#737373] dark:focus:bg-[#1F1F1F]"
            }
          />
          <button
            type="submit"
            disabled={!query.trim()}
            aria-label="Add team"
            className={
              isWizard
                ? "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#111111] bg-white text-[#111111] transition-all hover:bg-[#111111] hover:text-white active:scale-95 disabled:opacity-30 dark:border-white dark:bg-[#0A0A0A] dark:text-white dark:hover:bg-white dark:hover:text-[#0A0A0A]"
                : "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F4F4F4] text-[#525252] transition-colors hover:bg-[#E5E5E5] hover:text-[#111111] disabled:opacity-30 dark:bg-[#171717] dark:text-[#A3A3A3] dark:hover:bg-[#242424] dark:hover:text-white"
            }
          >
            <Plus className="h-4 w-4" />
          </button>
        </form>

        {showDropdown && (
          <div
            role="listbox"
            className="absolute left-0 right-12 z-30 mt-1.5 overflow-hidden rounded-xl border border-[#E5E5E5] bg-white py-1 shadow-lg dark:border-[#2A2A2A] dark:bg-[#141414]"
          >
            {suggestions.length > 0 ? (
              suggestions.map((entry, idx) => {
                const active = idx === highlightIdx;
                return (
                  <button
                    key={`${entry.league}-${entry.name}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectEntry(entry);
                    }}
                    onMouseEnter={() => setHighlightIdx(idx)}
                    className={`flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left text-sm transition-colors ${
                      active
                        ? "bg-[#F4F4F4] text-[#111111] dark:bg-[#222222] dark:text-[#FAFAFA]"
                        : "text-[#404040] hover:bg-[#FAFAFA] dark:text-[#D4D4D4] dark:hover:bg-[#1C1C1C]"
                    }`}
                  >
                    <span className="truncate font-medium">{entry.name}</span>
                    <span className="shrink-0 rounded-full border border-[#E5E5E5] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#737373] dark:border-[#333333] dark:text-[#A3A3A3]">
                      {entry.league}
                    </span>
                  </button>
                );
              })
            ) : (
              <div className="px-3.5 py-2.5 text-xs text-[#737373] dark:text-[#A3A3A3]">
                No matching sports team found.
              </div>
            )}
          </div>
        )}
      </div>

      {error && (
        <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
      )}

      {isWizard && teams.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {teams.map((team) => (
            <span
              key={team}
              className="animate-check-pop inline-flex items-center gap-1.5 rounded-full border border-[#D4D4D4] bg-[#E5E5E5] px-3.5 py-1.5 text-xs font-medium text-[#111111] dark:border-white dark:bg-white dark:text-[#0A0A0A]"
            >
              <span>{team}</span>
              <button
                type="button"
                onClick={() => onRemoveTeam(team)}
                aria-label={`Remove ${team}`}
                className="opacity-65 transition-opacity hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div
        className={
          isWizard
            ? "flex flex-wrap gap-1.5"
            : "flex flex-wrap gap-3 pt-0.5 text-xs text-[#8A8A8A] dark:text-[#737373]"
        }
      >
        {quickTeams
          .filter((t) => !teams.some((existing) => existing.toLowerCase() === t.toLowerCase()))
          .map((team) => (
            <button
              key={team}
              type="button"
              onClick={() => {
                onAddTeam(team);
                setError(null);
              }}
              className={
                isWizard
                  ? "rounded-full border border-[#E5E5E5] px-3 py-1 text-xs text-[#737373] transition-all hover:border-[#A3A3A3] hover:text-[#111111] active:scale-[0.96] dark:border-[#262626] dark:text-[#A3A3A3] dark:hover:border-[#525252] dark:hover:text-white"
                  : "transition-colors hover:text-[#111111] dark:hover:text-white"
              }
            >
              + {team}
            </button>
          ))}
      </div>
    </div>
  );
}
