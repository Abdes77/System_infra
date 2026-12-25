// The files that are the same for every website (track TWS1; autobuild/SPEC.md Q45.106): the browser
// script and the fonts of a style sheet. A hosted function has them in a folder `site/` beside its
// bundle, a local stack reads them in the repository. A request only ever names one of this list,
// never a path. A site is served without a file that is not there: its pages work without the script
// and show the fonts of the device.
import { readFileSync } from 'node:fs';
import { SITE_FONTS } from '@erp/site';
import { contentHash } from './addresses.ts';

type Bytes = Uint8Array<ArrayBuffer>;

/** Name in the folder `site/`, and where the repository has it. */
const SCRIPT = { file: 'site.js', source: 'packages/site/dist/site.js' };
export const SITE_ASSET_FILES: readonly { file: string; source: string }[] = [
  SCRIPT,
  ...SITE_FONTS,
];

export interface SiteAssets {
  /** The browser script, with the hash in its address. */
  script: { bytes: Bytes; hash: string } | null;
  /** By the name in the address: `manrope-wght.woff2`. */
  fonts: ReadonlyMap<string, Bytes>;
  /** The files that are not there, for the health answer. */
  missing: readonly string[];
}

const BESIDE = new URL('./site/', import.meta.url);
const REPOSITORY = new URL('../../../../', import.meta.url);

function read(address: URL): Bytes | null {
  try {
    return new Uint8Array(readFileSync(address));
  } catch {
    return null;
  }
}

const assetsOf = (bytesOf: (file: string, source: string) => Bytes | null): SiteAssets => {
  const script = bytesOf(SCRIPT.file, SCRIPT.source);
  const fonts = new Map<string, Bytes>();
  const missing = script === null ? [SCRIPT.file] : [];
  for (const { file, source } of SITE_FONTS) {
    const bytes = bytesOf(file, source);
    if (bytes === null) missing.push(file);
    else fonts.set(file.slice(file.lastIndexOf('/') + 1), bytes);
  }
  return { script: script && { bytes: script, hash: contentHash(script) }, fonts, missing };
};

let whole: SiteAssets | undefined;

/** The files of this build, kept once all are there; one that is missing is looked for again. */
export function siteAssets(): SiteAssets {
  if (whole !== undefined) return whole;
  const found = assetsOf(
    (file, source) => read(new URL(file, BESIDE)) ?? read(new URL(source, REPOSITORY)),
  );
  if (found.missing.length === 0) whole = found;
  return found;
}

/** The files of a folder laid out as `site/` beside a bundle. */
export const assetsIn = (folder: URL): SiteAssets =>
  assetsOf((file) => read(new URL(file, folder)));
