import { promises as fs } from "node:fs";
import path from "node:path";

const CONFIG_FILE = "pictogrammers.config.json";

export interface ProjectConfig {
  /** the ONE library this project draws icons from — the coherence anchor */
  library: string;
  version?: string;
  defaultSize?: number;
  defaultColor?: string;
  /** preferred MDI variant so the set stays visually uniform */
  variant?: "outline" | "filled" | "any";
  /** running inventory of icons pulled into the project */
  usedIcons?: string[];
}

export function resolveProjectDir(dir?: string): string {
  return dir ?? process.env.PICTOGRAMMERS_PROJECT_DIR ?? process.cwd();
}

function configPath(dir: string): string {
  return path.join(dir, CONFIG_FILE);
}

export async function readProjectConfig(dir?: string): Promise<ProjectConfig | null> {
  try {
    const raw = await fs.readFile(configPath(resolveProjectDir(dir)), "utf8");
    return JSON.parse(raw) as ProjectConfig;
  } catch {
    return null;
  }
}

export async function writeProjectConfig(
  config: ProjectConfig,
  dir?: string,
): Promise<string> {
  const target = configPath(resolveProjectDir(dir));
  await fs.writeFile(target, JSON.stringify(config, null, 2) + "\n", "utf8");
  return target;
}

/** Add an icon name to the project's inventory (deduped, sorted). */
export async function recordUsedIcon(name: string, dir?: string): Promise<void> {
  const config = await readProjectConfig(dir);
  if (!config) return; // no pinned project => nothing to track
  const set = new Set(config.usedIcons ?? []);
  set.add(name);
  config.usedIcons = [...set].sort();
  await writeProjectConfig(config, dir);
}

/**
 * Decide which library a request should use and whether it breaks coherence.
 * If the project is pinned and the caller asks for a different library, we
 * surface a warning rather than silently mixing styles.
 */
export async function resolveLibrary(
  requested: string | undefined,
  dir?: string,
): Promise<{ library: string; pinned: string | null; warning?: string }> {
  const config = await readProjectConfig(dir);
  const pinned = config?.library ?? null;

  if (!requested) {
    return {
      library: pinned ?? "mdi",
      pinned,
      warning: pinned
        ? undefined
        : "No project icon library is pinned; defaulting to 'mdi'. Call init_project_icons to pin one for coherence.",
    };
  }
  if (pinned && requested !== pinned) {
    return {
      library: requested,
      pinned,
      warning:
        `⚠ Coherence: this project is pinned to '${pinned}' but you requested '${requested}'. ` +
        `Mixing icon libraries breaks visual consistency. Prefer '${pinned}', or re-pin with init_project_icons.`,
    };
  }
  return { library: requested, pinned };
}
