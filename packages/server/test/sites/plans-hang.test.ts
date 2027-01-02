// The load of the plans on the platform database (TWS15S06, finding 1 of
// autobuild/archive/TWS15/reports/TWS15prices.review.md; packages/server/src/sites/plans.ts): the process of the
// websites has two connections to it, and the plans never have both. It locks a whole table, so it
// has a database of its own; the limits of a process are set once, so the site app runs in a process
// of its own (plans-hang.child.ts).
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  createScratch,
  dropScratch,
  envFor,
  SCRATCH_TIMEOUT_MS,
} from '../../../db/test/registry/scratch.ts';
import type { Answered } from './plans-hang.child.ts';
import { SITES } from './serve-support.ts';

const root = resolve(__dirname, '../../../..');
const childFile = fileURLToPath(new URL('./plans-hang.child.ts', import.meta.url));
const CASE_MS = 60_000;

let scratch = '';
beforeAll(async () => {
  scratch = await createScratch('erp_ts6a_plans_');
}, SCRATCH_TIMEOUT_MS);
afterAll(() => dropScratch(scratch), SCRATCH_TIMEOUT_MS);

it(
  "while a table of the plans hangs, another company's site is answered 200 each time, beside a page with two sections of plans that is asked for again and again",
  async () => {
    const child = spawn(process.execPath, ['--import', 'tsx', childFile], {
      cwd: root,
      env: {
        ...envFor(scratch),
        // The pages are JSX of another package, which tsx reads with these settings only.
        TSX_TSCONFIG_PATH: resolve(root, 'tools/dev/tsconfig.json'),
        SITES_DOMAIN: SITES,
        SITES_SIGNING_KEY: 'made-up-signing-key-of-this-test-0123456789',
      },
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    });
    let said = '';
    child.stderr?.setEncoding('utf8').on('data', (text) => {
      said += text;
    });
    let answered: Answered | undefined;
    child.on('message', (message) => {
      answered = message as Answered;
    });
    try {
      const [code] = await once(child, 'close');
      expect(code, said).toBe(0);
    } finally {
      child.kill('SIGKILL');
    }
    if (!answered) throw new Error(said);
    const { before, after, plans, other, counted, sent } = answered;
    const told = JSON.stringify(answered);

    // The plans were there, went with the table, and came back with it; the page never failed.
    expect([before, after], told).toEqual([2, 2]);
    expect(plans.length, told).toBeGreaterThan(1);
    for (const { status, cards, ms } of plans) {
      expect([status, cards], told).toEqual([200, 0]);
      expect(ms, told).toBeLessThan(3_000);
    }
    // Nobody else waits for a statement of the plans, which would be 1 s.
    expect(other.length, told).toBeGreaterThan(20);
    expect(new Set(other.map(({ status }) => status)), told).toEqual(new Set([200]));
    expect(Math.max(...other.map(({ ms }) => ms)), told).toBeLessThan(900);
    // The door shares its connection with the plans, and still counts in its 1.5 s.
    expect(counted.length, told).toBeGreaterThan(2);
    expect(new Set(counted.map(({ how }) => how)), told).toEqual(new Set(['counted']));
    // And a whole sending passes, whose counts stand behind each other in those 1.5 s: every visitor of
    // the other company gets a ticket and may say yes, also while the plans are tried once more.
    expect(sent.length, told).toBeGreaterThan(5);
    for (const { ticket, status } of sent) expect([ticket, status], told).toEqual([200, 200]);
  },
  CASE_MS,
);
