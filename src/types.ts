/** Shape of the raw data files served from https://pictogrammers.com/data/ */

export interface RawTag {
  name: string;
  slug: string;
}

export interface RawIcon {
  /** name (kebab-case slug), e.g. "account-cog" */
  n: string;
  /** aliases */
  al: string[];
  /** codepoint (hex string), e.g. "F013" */
  cp: string;
  /** version the icon was added in */
  v: string;
  /** author hash */
  a: string;
  /** tag indices into the library `t` array */
  t: number[];
  /** SVG path `d` attribute */
  p: string;
  /** search terms */
  st: string[];
}

export interface RawLibraryData {
  /** version */
  v: string;
  /** deprecated count */
  d: number;
  /** release date (ISO) */
  r: string;
  /** tags */
  t: RawTag[];
  /** icons */
  i: RawIcon[];
}

export interface LibrariesIndex {
  [id: string]: {
    count: number;
    date: string;
    deprecatedCount: number;
    version: string;
  };
}

/** Static metadata we keep about each library the site publishes. */
export interface LibraryMeta {
  id: string;
  name: string;
  /** npm package holding the JS path data */
  jsPackage: string;
  /** npm package holding the raw SVGs */
  svgPackage: string;
  /** React component package, if any */
  reactPackage?: string;
  /** viewBox side length (icons are square) */
  gridSize: number;
  /** short description of the visual style, for coherence guidance */
  style: string;
}

/** A resolved icon, library-agnostic, ready to render. */
export interface Icon {
  library: string;
  name: string;
  aliases: string[];
  codepoint: string;
  version: string;
  tags: string[];
  path: string;
  gridSize: number;
}
