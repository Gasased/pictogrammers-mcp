import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  Icon,
  LibrariesIndex,
  LibraryMeta,
  RawLibraryData,
} from "./types.js";

const BASE_URL = process.env.PICTOGRAMMERS_BASE_URL ?? "https://pictogrammers.com/data";

const CACHE_DIR =
  process.env.PICTOGRAMMERS_CACHE_DIR ??
  path.join(os.homedir(), ".pictogrammers-mcp", "cache");

/** How long the top-level libraries index stays fresh (ms). */
const INDEX_TTL = 1000 * 60 * 60 * 24; // 1 day

/**
 * Known libraries. `gridSize` is the viewBox side length; MDI/MDIL render on a
 * 24x24 grid, Memory on a 22x22 grid. Pinning a project to ONE of these is what
 * guarantees a visually coherent icon set.
 */
export const LIBRARIES: Record<string, LibraryMeta> = {
  mdi: {
    id: "mdi",
    name: "Material Design Icons",
    jsPackage: "@mdi/js",
    svgPackage: "@mdi/svg",
    reactPackage: "@mdi/react",
    gridSize: 24,
    style:
      "Bold, filled Material Design style on a 24x24 grid. The largest set (~7400 icons); most icons have a matching '-outline' variant.",
  },
  mdil: {
    id: "mdil",
    name: "Material Design Icons Light",
    jsPackage: "@mdi/light-js",
    svgPackage: "@mdi/light-svg",
    gridSize: 24,
    style:
      "Thin, single-weight line icons on a 24x24 grid. Small set (~260 icons); pair only with other MDI Light icons for a delicate, lightweight look.",
  },
  memory: {
    id: "memory",
    name: "Memory Icons",
    jsPackage: "@pictogrammers/memory",
    svgPackage: "@pictogrammers/memory",
    gridSize: 22,
    style:
      "Pixel-precise icons designed on a 22x22 grid for low-resolution / embedded displays. ~650 icons.",
  },
};

export function isKnownLibrary(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(LIBRARIES, id);
}

async function ensureCacheDir(): Promise<void> {
  await fs.mkdir(CACHE_DIR, { recursive: true });
}

async function readCache(file: string, maxAge?: number): Promise<string | null> {
  try {
    const full = path.join(CACHE_DIR, file);
    const stat = await fs.stat(full);
    if (maxAge !== undefined && Date.now() - stat.mtimeMs > maxAge) return null;
    return await fs.readFile(full, "utf8");
  } catch {
    return null;
  }
}

async function writeCache(file: string, contents: string): Promise<void> {
  await ensureCacheDir();
  await fs.writeFile(path.join(CACHE_DIR, file), contents, "utf8");
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

/** Fetch the library version index (cached for a day). */
export async function getLibrariesIndex(): Promise<LibrariesIndex> {
  const cached = await readCache("libraries.json", INDEX_TTL);
  if (cached) return JSON.parse(cached) as LibrariesIndex;

  const data = await fetchJson<LibrariesIndex>(`${BASE_URL}/libraries.json`);
  await writeCache("libraries.json", JSON.stringify(data));
  return data;
}

const rawCache = new Map<string, RawLibraryData>();

/**
 * Load and cache the full raw data for a library. Cached to disk keyed by
 * version, so once fetched the server works offline and never re-downloads
 * the same version.
 */
export async function getRawLibrary(libraryId: string): Promise<RawLibraryData> {
  if (!isKnownLibrary(libraryId)) {
    throw new Error(
      `Unknown library "${libraryId}". Known libraries: ${Object.keys(LIBRARIES).join(", ")}.`,
    );
  }
  if (rawCache.has(libraryId)) return rawCache.get(libraryId)!;

  const index = await getLibrariesIndex();
  const version = index[libraryId]?.version;
  if (!version) throw new Error(`Library "${libraryId}" is not published in the index.`);

  const file = `${libraryId}-${version}.json`;
  let data: RawLibraryData;
  const cached = await readCache(file);
  if (cached) {
    data = JSON.parse(cached) as RawLibraryData;
  } else {
    data = await fetchJson<RawLibraryData>(`${BASE_URL}/${file}`);
    await writeCache(file, JSON.stringify(data));
  }
  rawCache.set(libraryId, data);
  return data;
}

/** Resolve a single icon by exact name (or alias) within a library. */
export async function findIcon(
  libraryId: string,
  name: string,
): Promise<Icon | null> {
  const raw = await getRawLibrary(libraryId);
  const meta = LIBRARIES[libraryId];
  const needle = name.trim().toLowerCase();
  const hit =
    raw.i.find((i) => i.n === needle) ??
    raw.i.find((i) => i.al.includes(needle));
  if (!hit) return null;
  return {
    library: libraryId,
    name: hit.n,
    aliases: hit.al,
    codepoint: hit.cp,
    version: hit.v,
    tags: hit.t.map((idx) => raw.t[idx]?.name).filter(Boolean) as string[],
    path: hit.p,
    gridSize: meta.gridSize,
  };
}

export function cacheDir(): string {
  return CACHE_DIR;
}
