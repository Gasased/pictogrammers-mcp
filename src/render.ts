import { LIBRARIES } from "./data.js";
import type { Icon } from "./types.js";

export type RenderFormat =
  | "svg"
  | "svg-path"
  | "jsx"
  | "react-mdi"
  | "js-constant"
  | "data-uri";

export interface RenderOptions {
  format?: RenderFormat;
  /** pixel size for svg/jsx/data-uri (default = the icon's native grid size) */
  size?: number;
  /** fill color; defaults to "currentColor" so icons inherit text color */
  color?: string;
}

/** account-cog -> mdiAccountCog (prefix depends on the library). */
export function jsConstantName(icon: Icon): string {
  const prefix = icon.library === "mdil" ? "mdil" : icon.library === "mdi" ? "mdi" : icon.library;
  const pascal = icon.name
    .split("-")
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join("");
  return `${prefix}${pascal}`;
}

export function svgMarkup(icon: Icon, opts: RenderOptions = {}): string {
  const size = opts.size ?? icon.gridSize;
  const color = opts.color ?? "currentColor";
  const grid = icon.gridSize;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" ` +
    `viewBox="0 0 ${grid} ${grid}" role="img" aria-label="${icon.name}">` +
    `<path fill="${color}" d="${icon.path}"/>` +
    `</svg>`
  );
}

function jsxMarkup(icon: Icon, opts: RenderOptions = {}): string {
  const size = opts.size ?? icon.gridSize;
  const color = opts.color ?? "currentColor";
  const grid = icon.gridSize;
  return (
    `<svg width={${size}} height={${size}} viewBox="0 0 ${grid} ${grid}" ` +
    `role="img" aria-label="${icon.name}">\n` +
    `  <path fill="${color}" d="${icon.path}" />\n` +
    `</svg>`
  );
}

function reactMdiSnippet(icon: Icon, opts: RenderOptions = {}): string {
  const pkgJs = LIBRARIES[icon.library]?.jsPackage ?? "@mdi/js";
  const varName = jsConstantName(icon);
  const sizePx = opts.size ?? icon.gridSize;
  const colorProp = opts.color ? ` color="${opts.color}"` : "";
  return (
    `import Icon from '@mdi/react';\n` +
    `import { ${varName} } from '${pkgJs}';\n\n` +
    `<Icon path={${varName}} size={${(sizePx / 24).toFixed(3).replace(/\.?0+$/, "")}}${colorProp} />`
  );
}

function jsConstantSnippet(icon: Icon): string {
  const pkgJs = LIBRARIES[icon.library]?.jsPackage ?? "@mdi/js";
  return `import { ${jsConstantName(icon)} } from '${pkgJs}';`;
}

export function dataUri(icon: Icon, opts: RenderOptions = {}): string {
  const svg = svgMarkup(icon, opts);
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function render(icon: Icon, opts: RenderOptions = {}): string {
  switch (opts.format ?? "svg") {
    case "svg":
      return svgMarkup(icon, opts);
    case "svg-path":
      return icon.path;
    case "jsx":
      return jsxMarkup(icon, opts);
    case "react-mdi":
      return reactMdiSnippet(icon, opts);
    case "js-constant":
      return jsConstantSnippet(icon);
    case "data-uri":
      return dataUri(icon, opts);
    default:
      return svgMarkup(icon, opts);
  }
}
