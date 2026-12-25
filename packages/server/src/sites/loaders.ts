// What fills a part of a page with the tenant's data when the page is made (track TWS1): a part
// names its loaders, and the track that owns the data registers them in register.ts.
import { keyedList } from './keyed.ts';
import type { ShownSite } from './serve.ts';

/** A section of a site's document, as a loader gets it. */
export interface SiteSectionRef {
  id: string;
  part: string;
  variant: string;
  content: unknown;
  facts: readonly string[];
}

export interface SiteLoader {
  /** A page with a live loader (free times, stock) is never kept. */
  live: boolean;
  /** `site` may be new or paused: a private preview shows the same data as the page will. */
  load(site: ShownSite, section: SiteSectionRef, language: string): Promise<unknown>;
}

const loaders = keyedList<SiteLoader>('registerSiteLoader');

/** Adds a loader; a key given twice is a `TypeError`. */
export function registerSiteLoader(key: string, loader: SiteLoader): void {
  loaders.add(key, loader);
}

/** The loader of a key, or null. */
export function siteLoader(key: string): SiteLoader | null {
  return loaders.get(key);
}

/** The keys of the loaders, sorted. */
export const loaderKeys = (): string[] => loaders.keys();
