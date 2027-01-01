// What runs when a visitor said yes, in the change that stores the answer (track TWS3; autobuild/
// SPEC.md "Contracts of this track"). TWS6 adds the draw of its tests. The list may be empty, and a
// `keyedList` throws when an empty one is run: whoever runs it asks `answerKeys()` first.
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
