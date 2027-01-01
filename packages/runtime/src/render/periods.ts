// The initial periods of `report.params` (`@erp/print/report/periods`), loaded with the first page
// that has such a bar: no other page needs them, so they are not in the first load. A failed load
// is asked anew the next time.
import type { BlockNode } from '@erp/config';

type Periods = typeof import('@erp/print/report/periods');
let periods: Periods | undefined;
let coming: Promise<void> | undefined;

/** Loads the periods; rejects when their code does not come. */
export function loadPeriods(): Promise<void> {
  coming ??= import('@erp/print/report/periods').then(
    (loaded) => {
      periods = loaded;
    },
    (error: unknown) => {
      coming = undefined;
      throw error;
    },
  );
  return coming;
}

/** Whether the page has a `report.params`. A text that only says so loads them for nothing. */
const asks = (root: BlockNode): boolean => JSON.stringify(root).includes('"report.params"');

/** Whether the start of a page waits for the periods. */
export const awaitsPeriods = (root: BlockNode): boolean => !periods && asks(root);

/** The periods for a page that has a bar; undefined for any other. */
export function periodsFor(root: BlockNode): Periods | undefined {
  if (!asks(root)) return undefined;
  if (!periods) throw new Error('loadPeriods() comes first');
  return periods;
}
