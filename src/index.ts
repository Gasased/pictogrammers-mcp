#!/usr/bin/env node
import { promises as fs } from "node:fs";
import path from "node:path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import {
  findIcon,
  getLibrariesIndex,
  isKnownLibrary,
  LIBRARIES,
} from "./data.js";
import { listTags, searchIcons } from "./search.js";
import { render, svgMarkup, type RenderFormat } from "./render.js";
import {
  readProjectConfig,
  recordUsedIcon,
  resolveLibrary,
  resolveProjectDir,
  writeProjectConfig,
  type ProjectConfig,
} from "./project.js";

const VERSION = "1.0.0";

function textResult(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], isError };
}

function jsonResult(value: unknown) {
  return textResult(JSON.stringify(value, null, 2));
}

const server = new Server(
  { name: "pictogrammers-mcp", version: VERSION },
  { capabilities: { tools: {} } },
);

const TOOLS = [
  {
    name: "init_project_icons",
    description:
      "Pin this project to ONE Pictogrammers icon library so every icon you add stays visually coherent. Writes pictogrammers.config.json at the project root. Call this once before adding icons.",
    inputSchema: {
      type: "object",
      properties: {
        library: {
          type: "string",
          enum: Object.keys(LIBRARIES),
          description:
            "The single library to draw all icons from. 'mdi' (bold filled, ~7400 icons) is the usual choice; 'mdil' is thin line icons; 'memory' is 22x22 pixel icons.",
        },
        variant: {
          type: "string",
          enum: ["filled", "outline", "any"],
          description:
            "Preferred MDI variant. 'filled' or 'outline' keeps the whole set uniform (MDI ships both for most icons).",
        },
        defaultSize: { type: "number", description: "Default pixel size for rendered SVGs." },
        defaultColor: {
          type: "string",
          description: "Default fill color. 'currentColor' (default) makes icons inherit text color.",
        },
        projectDir: { type: "string", description: "Project root. Defaults to the server's working directory." },
      },
      required: ["library"],
    },
  },
  {
    name: "project_icon_status",
    description:
      "Show the pinned icon library for this project, its defaults, and the inventory of icons used so far.",
    inputSchema: {
      type: "object",
      properties: {
        projectDir: { type: "string", description: "Project root. Defaults to the server's working directory." },
      },
    },
  },
  {
    name: "list_libraries",
    description:
      "List the available Pictogrammers icon libraries with their style, grid size, icon count and npm packages.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_tags",
    description: "List the category tags for a library, so you can browse/filter icons by category.",
    inputSchema: {
      type: "object",
      properties: {
        library: { type: "string", enum: Object.keys(LIBRARIES), description: "Library id. Defaults to the pinned project library or 'mdi'." },
        projectDir: { type: "string" },
      },
    },
  },
  {
    name: "search_icons",
    description:
      "Search icons by keyword. Returns ranked matches (name, aliases, tags, codepoint). Defaults to the project's pinned library and variant for coherence. Use get_icon to fetch the actual SVG.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keywords, e.g. 'account settings' or 'shopping cart'." },
        library: { type: "string", enum: Object.keys(LIBRARIES), description: "Override the library. Defaults to the pinned project library." },
        tag: { type: "string", description: "Filter to a category tag by slug or name (see list_tags)." },
        variant: { type: "string", enum: ["filled", "outline", "any"], description: "Bias ranking toward filled or outline. Defaults to the project's variant." },
        limit: { type: "number", description: "Max results (1-100, default 20)." },
        projectDir: { type: "string" },
      },
      required: ["query"],
    },
  },
  {
    name: "get_icon",
    description:
      "Fetch one icon and render it in the format you need instead of hand-writing SVG. Formats: svg (default), svg-path, jsx, react-mdi, js-constant, data-uri. Records the icon in the project inventory and warns if it breaks coherence with the pinned library.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Exact icon name (kebab-case), e.g. 'account-cog'. Use search_icons to find it." },
        library: { type: "string", enum: Object.keys(LIBRARIES), description: "Override the library. Defaults to the pinned project library." },
        format: {
          type: "string",
          enum: ["svg", "svg-path", "jsx", "react-mdi", "js-constant", "data-uri"],
          description: "Output format. Default 'svg'.",
        },
        size: { type: "number", description: "Pixel size. Defaults to project default or the icon's native grid size." },
        color: { type: "string", description: "Fill color. Defaults to project default or 'currentColor'." },
        projectDir: { type: "string" },
      },
      required: ["name"],
    },
  },
  {
    name: "download_icons",
    description:
      "Download one or more icons to disk as .svg files (or a JSON map of svg/data-uri) into outputDir. Enforces the pinned library for coherence and records them in the project inventory.",
    inputSchema: {
      type: "object",
      properties: {
        names: { type: "array", items: { type: "string" }, description: "Icon names to download." },
        outputDir: { type: "string", description: "Directory to write files into (created if missing)." },
        library: { type: "string", enum: Object.keys(LIBRARIES), description: "Override the library. Defaults to the pinned project library." },
        format: { type: "string", enum: ["svg", "data-uri", "json"], description: "'svg' (default) writes <name>.svg files; 'json' writes an icons.json map of path data; 'data-uri' writes a data-uris.json map." },
        size: { type: "number" },
        color: { type: "string" },
        projectDir: { type: "string" },
      },
      required: ["names", "outputDir"],
    },
  },
] as const;

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

type Args = Record<string, any>;

async function handleInitProject(args: Args) {
  const library = String(args.library);
  if (!isKnownLibrary(library)) return textResult(`Unknown library "${library}".`, true);
  const index = await getLibrariesIndex();
  const config: ProjectConfig = {
    library,
    version: index[library]?.version,
    variant: args.variant ?? "any",
    defaultSize: args.defaultSize,
    defaultColor: args.defaultColor ?? "currentColor",
    usedIcons: (await readProjectConfig(args.projectDir))?.usedIcons ?? [],
  };
  const file = await writeProjectConfig(config, args.projectDir);
  const meta = LIBRARIES[library];
  return jsonResult({
    ok: true,
    message: `Project pinned to ${meta.name} (${library}). All icons will be drawn from this library for coherence.`,
    configFile: file,
    config,
    style: meta.style,
  });
}

async function handleProjectStatus(args: Args) {
  const config = await readProjectConfig(args.projectDir);
  if (!config) {
    return jsonResult({
      pinned: false,
      projectDir: resolveProjectDir(args.projectDir),
      message: "No pictogrammers.config.json found. Call init_project_icons to pin a library.",
    });
  }
  return jsonResult({
    pinned: true,
    projectDir: resolveProjectDir(args.projectDir),
    library: config.library,
    libraryName: LIBRARIES[config.library]?.name,
    variant: config.variant ?? "any",
    defaultSize: config.defaultSize,
    defaultColor: config.defaultColor,
    iconCount: config.usedIcons?.length ?? 0,
    usedIcons: config.usedIcons ?? [],
  });
}

async function handleListLibraries() {
  const index = await getLibrariesIndex();
  return jsonResult(
    Object.values(LIBRARIES).map((l) => ({
      id: l.id,
      name: l.name,
      style: l.style,
      gridSize: l.gridSize,
      count: index[l.id]?.count,
      version: index[l.id]?.version,
      jsPackage: l.jsPackage,
      svgPackage: l.svgPackage,
      reactPackage: l.reactPackage,
    })),
  );
}

async function handleListTags(args: Args) {
  const { library, warning } = await resolveLibrary(args.library, args.projectDir);
  const tags = await listTags(library);
  return jsonResult({ library, warning, tags });
}

async function handleSearch(args: Args) {
  const { library, warning } = await resolveLibrary(args.library, args.projectDir);
  const config = await readProjectConfig(args.projectDir);
  const variant = args.variant ?? config?.variant ?? "any";
  const hits = await searchIcons({
    query: String(args.query),
    library,
    tag: args.tag,
    limit: args.limit,
    variant,
  });
  return jsonResult({
    library,
    variant,
    warning,
    count: hits.length,
    results: hits.map((h) => ({
      name: h.name,
      aliases: h.aliases,
      tags: h.tags,
      codepoint: h.codepoint,
      outline: h.outline,
    })),
    hint: hits.length ? `Use get_icon with name "${hits[0].name}" to fetch its SVG.` : "No matches. Try broader keywords or list_tags to browse.",
  });
}

async function handleGetIcon(args: Args) {
  const { library, warning } = await resolveLibrary(args.library, args.projectDir);
  const config = await readProjectConfig(args.projectDir);
  const icon = await findIcon(library, String(args.name));
  if (!icon) {
    const alt = await searchIcons({ query: String(args.name), library, limit: 5 });
    return textResult(
      `Icon "${args.name}" not found in '${library}'.` +
        (alt.length ? ` Did you mean: ${alt.map((a) => a.name).join(", ")}?` : ""),
      true,
    );
  }
  const format = (args.format as RenderFormat) ?? "svg";
  const output = render(icon, {
    format,
    size: args.size ?? config?.defaultSize,
    color: args.color ?? config?.defaultColor,
  });
  await recordUsedIcon(icon.name, args.projectDir);

  const parts: string[] = [];
  if (warning) parts.push(warning + "\n");
  parts.push(output);
  parts.push(
    `\n---\nicon: ${icon.name} · library: ${library} · ` +
      `viewBox: 0 0 ${icon.gridSize} ${icon.gridSize} · added: v${icon.version}` +
      (icon.tags.length ? ` · tags: ${icon.tags.join(", ")}` : ""),
  );
  return textResult(parts.join("\n"));
}

async function handleDownload(args: Args) {
  const { library, warning } = await resolveLibrary(args.library, args.projectDir);
  const config = await readProjectConfig(args.projectDir);
  const names: string[] = Array.isArray(args.names) ? args.names.map(String) : [];
  if (!names.length) return textResult("No icon names provided.", true);
  const outputDir = String(args.outputDir);
  await fs.mkdir(outputDir, { recursive: true });

  const format = (args.format as string) ?? "svg";
  const size = args.size ?? config?.defaultSize;
  const color = args.color ?? config?.defaultColor;

  const written: string[] = [];
  const missing: string[] = [];
  const svgMap: Record<string, string> = {};
  const pathMap: Record<string, string> = {};

  for (const name of names) {
    const icon = await findIcon(library, name);
    if (!icon) {
      missing.push(name);
      continue;
    }
    const svg = svgMarkup(icon, { size, color });
    if (format === "svg") {
      const file = path.join(outputDir, `${icon.name}.svg`);
      await fs.writeFile(file, svg, "utf8");
      written.push(file);
    } else if (format === "data-uri") {
      svgMap[icon.name] = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    } else {
      pathMap[icon.name] = icon.path;
    }
    await recordUsedIcon(icon.name, args.projectDir);
  }

  if (format === "data-uri") {
    const file = path.join(outputDir, "data-uris.json");
    await fs.writeFile(file, JSON.stringify(svgMap, null, 2), "utf8");
    written.push(file);
  } else if (format === "json") {
    const file = path.join(outputDir, "icons.json");
    await fs.writeFile(
      file,
      JSON.stringify({ library, gridSize: LIBRARIES[library].gridSize, icons: pathMap }, null, 2),
      "utf8",
    );
    written.push(file);
  }

  return jsonResult({
    ok: missing.length === 0,
    library,
    warning,
    format,
    written,
    downloaded: names.length - missing.length,
    missing,
  });
}

const HANDLERS: Record<string, (args: Args) => Promise<ReturnType<typeof textResult>>> = {
  init_project_icons: handleInitProject,
  project_icon_status: handleProjectStatus,
  list_libraries: handleListLibraries,
  list_tags: handleListTags,
  search_icons: handleSearch,
  get_icon: handleGetIcon,
  download_icons: handleDownload,
};

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args = {} } = req.params;
  const handler = HANDLERS[name];
  if (!handler) return textResult(`Unknown tool: ${name}`, true);
  try {
    return await handler(args as Args);
  } catch (err) {
    return textResult(`Error in ${name}: ${(err as Error).message}`, true);
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // stderr is safe for logging; stdout is the JSON-RPC channel.
  console.error(`pictogrammers-mcp v${VERSION} ready (stdio).`);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
