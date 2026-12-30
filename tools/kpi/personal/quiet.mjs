// QUIET: the admin's list of the audit log leaves out what colleagues made for themselves
// (`hiddenFromTenant` of @erp/db), however much of it lies in front of the page.
import { p95 } from '../jobs.mjs';
import { onDatabase, tenth } from './shared.mjs';

export const id = 'QUIET';
export const target =
  '10,000 hidden rows in front of a page do not make it slower than 200 ms at p95';

const HIDDEN = 10_000;
const READINGS = 200;
const MAX_MS = 200;

/** The reading of what `quiet` of api-child.ts answered; throws when it was not this page. */
export function quietReading({ ms, whole, inFront }) {
  if (ms.length < READINGS) throw new Error(`${ms.length} readings, fewer than ${READINGS}`);
  if (inFront < HIDDEN) throw new Error(`${inFront} hidden rows in front, fewer than ${HIDDEN}`);
  if (whole !== ms.length) {
    throw new Error(`${ms.length - whole} pages were not 50 ordinary rows and nothing else`);
  }
  const value = tenth(p95(ms));
  const detail =
    `p95 ${value} ms, slowest ${tenth(Math.max(...ms))} ms over ${ms.length} readings of the first ` +
    `page of audit.list (50 of 100 ordinary rows) behind ${inFront} rows personal.changed in ` +
    'tenant.audit_log_v2';
  return { value, pass: p95(ms) <= MAX_MS, detail };
}

export const measure = () =>
  onDatabase(id, async ({ say, child }) => {
    say(`a workspace with 100 ordinary rows and ${HIDDEN} hidden ones, then ${READINGS} readings`);
    const input = { kept: 100, hidden: HIDDEN, warm: 20, readings: READINGS };
    return quietReading(await child('api-child.ts').ask('quiet', input));
  });
