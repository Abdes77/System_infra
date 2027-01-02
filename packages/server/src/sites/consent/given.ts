// What runs when a visitor said yes, in the change that stores the answer (track TWS3; autobuild/
// SPEC.md "Contracts of this track"). TWS6 adds the draw of its tests. The list may be empty: then
// nothing runs.
import type { TenantWriteTx } from '@erp/db';
import { keyedList } from '../keyed.ts';
import type { SiteVisitor } from '../visitor.ts';

export type OnConsent = (
  tx: TenantWriteTx,
  given: {
    visitor: SiteVisitor;
    siteId: string;
    versionId: string;
    pageKey: string;
    fresh: boolean;
  },
) => Promise<void>;

const runs = keyedList<OnConsent>('onConsent');

/** Adds a line; a key given twice is a `TypeError`. */
export function onConsent(key: string, run: OnConsent): void {
  runs.add(key, run);
}

/** The keys of the list, sorted. */
export const answerKeys = (): string[] => runs.keys();

/** Runs the whole list in the order of its keys; one line that fails fails the change. */
export const consentGiven: OnConsent = async (tx, given) => {
  // A `keyedList` throws when an empty one is run.
  if (answerKeys().length === 0) return;
  for (const run of runs.inOrder()) await run(tx, given);
};
