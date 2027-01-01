// What runs with the page views the job `sites.visits` made visits of, in its change (track TWS3;
// autobuild/SPEC.md "Contracts of this track"). TWS6 adds the units of its tests. The list may be
// empty, and a `keyedList` throws when an empty one is run: whoever runs it asks `foldedKeys()` first.
import type { TenantWriteTx } from '@erp/db';
import { keyedList } from '../keyed.ts';

/** One page view that now belongs to a visit. */
export interface FoldedView {
  siteId: string;
  visitorId: string;
  visitId: string;
  versionId: string;
  pageKey: string;
  at: string;
}

export type OnVisitsFolded = (tx: TenantWriteTx, views: readonly FoldedView[]) => Promise<void>;

const runs = keyedList<OnVisitsFolded>('onVisitsFolded');

/** Adds a line; a key given twice is a `TypeError`. */
export function onVisitsFolded(key: string, run: OnVisitsFolded): void {
  runs.add(key, run);
}

/** The keys of the list, sorted. */
export const foldedKeys = (): string[] => runs.keys();
