import { getRawLibrary, LIBRARIES } from "./data.js";
import type { RawIcon, RawLibraryData } from "./types.js";

export interface SearchHit {
  library: string;
  name: string;
  aliases: string[];
  tags: string[];
  codepoint: string;
  version: string;
  /** true when the name ends with "-outline" */
  outline: boolean;
  score: number;
}

export interface SearchOptions {
  query: string;
  library: string;
  /** filter to a tag by slug or name (case-insensitive) */
  tag?: string;
  limit?: number;
  /** "outline" or "filled" — bias ranking toward that variant (MDI mostly) */
  variant?: "outline" | "filled" | "any";
}

function scoreIcon(icon: RawIcon, tokens: string[]): number {
  const name = icon.n;
  const haystacks = [name, ...icon.al, ...icon.st];
  let score = 0;

  for (const token of tokens) {
    let best = 0;
    if (name === token) best = Math.max(best, 100);
    else if (name.startsWith(token)) best = Math.max(best, 70);
    else if (name.split("-").includes(token)) best = Math.max(best, 60);
    else if (name.includes(token)) best = Math.max(best, 40);

    for (const alias of icon.al) {
      if (alias === token) best = Math.max(best, 55);
      else if (alias.includes(token)) best = Math.max(best, 30);
    }
    for (const term of icon.st) {
      if (term === token) best = Math.max(best, 45);
      else if (term.includes(token)) best = Math.max(best, 20);
    }
    // A token that matches nothing tanks the whole icon.
    if (best === 0) return 0;
    score += best;
  }

  // Prefer shorter names (closer to the concept) on ties.
  score -= name.length * 0.05;
  return score;
}

function matchesTag(icon: RawIcon, raw: RawLibraryData, tag: string): boolean {
  const needle = tag.trim().toLowerCase();
  return icon.t.some((idx) => {
    const t = raw.t[idx];
    return t && (t.slug === needle || t.name.toLowerCase() === needle);
  });
}

export async function searchIcons(opts: SearchOptions): Promise<SearchHit[]> {
  const raw = await getRawLibrary(opts.library);
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
  const tokens = opts.query
    .trim()
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);

  const variant = opts.variant ?? "any";

  const scored: SearchHit[] = [];
  for (const icon of raw.i) {
    if (opts.tag && !matchesTag(icon, raw, opts.tag)) continue;

    let score = tokens.length ? scoreIcon(icon, tokens) : 1;
    if (score <= 0) continue;

    const outline = icon.n.endsWith("-outline");
    if (variant === "outline") score += outline ? 8 : 0;
    else if (variant === "filled") score += outline ? 0 : 8;

    scored.push({
      library: opts.library,
      name: icon.n,
      aliases: icon.al,
      tags: icon.t.map((idx) => raw.t[idx]?.name).filter(Boolean) as string[],
      codepoint: icon.cp,
      version: icon.v,
      outline,
      score: Math.round(score * 100) / 100,
    });
  }

  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return scored.slice(0, limit);
}

/** List the tag catalog for a library (useful for browsing by category). */
export async function listTags(library: string) {
  const raw = await getRawLibrary(library);
  const counts = new Map<number, number>();
  for (const icon of raw.i) for (const t of icon.t) counts.set(t, (counts.get(t) ?? 0) + 1);
  return raw.t
    .map((t, idx) => ({ name: t.name, slug: t.slug, count: counts.get(idx) ?? 0 }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function libraryList() {
  return Object.values(LIBRARIES);
}
