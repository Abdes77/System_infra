// Which version of a page a visitor sees (track TWS1). Until TWS6 sets a picker for its tests of
// two versions it is the live one, and the page may be kept.
import type { LiveSite } from './serve.ts';
import type { SiteVisitor } from './visitor.ts';

/** `keep: false`: the page is this visitor's alone and is kept nowhere. */
export type VersionPicker = (
  site: LiveSite,
  page: string,
  visitor: SiteVisitor | null,
) => Promise<{ versionId: string; keep: boolean }>;

const live: VersionPicker = async (site) => ({ versionId: site.versionId, keep: true });
let picker = live;

/** Sets who chooses the version; called in register.ts only. */
export function setVersionPicker(pick: VersionPicker): void {
  picker = pick;
}

/** Whether a picker is set. */
export const pickerSet = (): boolean => picker !== live;

/** The version of `page` for this visitor. */
export const pickVersion: VersionPicker = (site, page, visitor) => picker(site, page, visitor);
