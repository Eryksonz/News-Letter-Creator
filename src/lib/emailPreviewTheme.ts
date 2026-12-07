"use client";

import { useEffect, useState } from "react";

export type SiteTheme = "light" | "dark";

/**
 * Tracks the website's active light/dark theme (`document.documentElement.classList.contains("dark")`)
 * so embedded newsletter preview iframes stay in sync with the site's ThemeToggle.
 */
export function useSiteTheme(): SiteTheme {
  const [theme, setTheme] = useState<SiteTheme>("light");

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setTheme(root.classList.contains("dark") ? "dark" : "light");
    sync();

    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  return theme;
}

/**
 * Finds and rewrites every `@media (prefers-color-scheme: dark) { ... }` block
 * using balanced brace matching so nested rules are handled cleanly.
 */
function rewriteDarkMediaBlocks(
  html: string,
  mode: "unwrap" | "strip"
): string {
  const mediaRe = /@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)\s*\{/gi;
  let result = "";
  let cursor = 0;

  while (cursor < html.length) {
    mediaRe.lastIndex = cursor;
    const match = mediaRe.exec(html);
    if (!match) {
      result += html.slice(cursor);
      break;
    }

    const blockStart = match.index;
    const bodyStart = mediaRe.lastIndex;
    let depth = 1;
    let i = bodyStart;
    while (i < html.length && depth > 0) {
      const ch = html[i];
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      i++;
    }

    if (depth !== 0) {
      // Malformed CSS — leave remainder untouched
      result += html.slice(cursor);
      break;
    }

    result += html.slice(cursor, blockStart);
    if (mode === "unwrap") {
      result += html.slice(bodyStart, i - 1);
    }
    cursor = i;
  }

  return result;
}

/**
 * Adapts a rendered newsletter HTML document for in-app iframe preview so it matches
 * the website's active theme rather than the OS `prefers-color-scheme`.
 * The original HTML remains untouched for copying, downloading, and sending via Resend.
 */
export function applyPreviewTheme(html: string, theme: SiteTheme): string {
  if (!html) return html;

  let out = rewriteDarkMediaBlocks(html, theme === "dark" ? "unwrap" : "strip");

  out = out
    .replace(
      /(<meta\s+name=["']color-scheme["']\s+content=["'])[^"']*(['"][^>]*>)/gi,
      `$1${theme}$2`
    )
    .replace(
      /(<meta\s+name=["']supported-color-schemes["']\s+content=["'])[^"']*(['"][^>]*>)/gi,
      `$1${theme}$2`
    )
    .replace(/color-scheme\s*:\s*light\s+dark\s*;/gi, `color-scheme: ${theme};`)
    .replace(
      /supported-color-schemes\s*:\s*light\s+dark\s*;/gi,
      `supported-color-schemes: ${theme};`
    );

  return out;
}
