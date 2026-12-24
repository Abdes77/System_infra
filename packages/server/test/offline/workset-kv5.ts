// The KOF5 harness (T21CS14a; docs/design/part-21.md section 9, KV5; SPEC Q21.56), on the runtime's
// real binding and working sets against the real server. First number: a device without rows gets a
// connection; the clock runs until the manifest of 2,000 deals is stored, which one transaction
// writes together with the sealed rows (so the re-check before the download counts too). Second
// number: a colleague changes a row of the set; from the committed change, one `changes.since`
// answer goes to the feed's listeners as the poller hands it over (the binding's `onFeedAnswer`), and
// the clock runs until the set holds the new version: the slowest of `CHANGES`, plus
// `FEED_ACTIVE_MS`, the longest the feed waits before that question while the user is active.
// Prints `KV5 {"rows":2000,"downloadMs":…,"changes":5,"storedMs":…,"pollMs":15000,"changeMs":…}`;
// tools/kpi/offline.mjs (`pnpm kpi:offline`) judges it. `pnpm test` does not collect it.
import { performance } from 'node:perf_hooks';
import { setTimeout } from 'node:timers/promises';
import type { RecordRow } from '@erp/records/model';
import { expect, it, vi } from 'vitest';
import { createFeedAnswers, FEED_ACTIVE_MS } from '../../../runtime/src/data/feed.ts';
import { rawStores } from '../../../runtime/test/device/fake-idb.ts';
import { FEED_HEADS_MS } from '../../src/feed/heads.ts';
import { DEAL, NAME } from '../procedures/support.ts';
import { offlineWorkspace, openDevice } from './kpi-device.ts';

const ROWS = 2000;
const CHANGES = 5;
const WAIT = { timeout: 60_000, interval: 10 };
/** In the name of every deal: none may be readable at rest. */
const MARKER = 'kof5-marker';

it('KOF5: 2,000 rows downloaded and sealed; a change of one stored', async () => {
  const space = await offlineWorkspace(ROWS);
  const { w, byColleague, seedDeals } = space;
  await seedDeals(Array.from({ length: ROWS }, (_, n) => `${MARKER} ${n}`));
  const device = await openDevice(space);
  const { binding, client, connection, sets, wire } = device;
  expect(await sets.typeIds()).toEqual([]);
  expect(wire.calls.some((call) => call.procedure === 'records.list')).toBe(false);

  // ---- the download ----
  const began = performance.now();
  connection.set('online');
  await vi.waitUntil(() => sets.manifest(DEAL), WAIT);
  const downloadMs = Math.round(performance.now() - began);
  const stored = (await binding.source.workingSet(DEAL)) as RecordRow[];
  expect(new Set(stored.map((row) => row.id)).size).toBe(ROWS);
  expect(stored.every((row) => String(row.values[NAME]).startsWith(MARKER))).toBe(true);
  const raw = await rawStores();
  expect(raw.rows?.length).toBeGreaterThan(0);
  expect(JSON.stringify(raw)).not.toContain(MARKER);
  // What the start still does is over before the next clock runs.
  await binding.syncNow();

  // ---- a colleague's change, by the feed ----
  const answers = createFeedAnswers({ client, tenantId: w.tenantId, onVersions: () => {} });
  let { cursor } = await wire.api.changes.since({ cursor: null });
  const times: number[] = [];
  for (let n = 0; n < CHANGES; n++) {
    // The server reads its feed heads at most once in `FEED_HEADS_MS`; a tab's own polls are 15 s
    // apart, so the poll of the change before this one must be older than that here too.
    await setTimeout(FEED_HEADS_MS + 100);
    // Rows from the newest to the oldest of the set, so of different chunks.
    const row = stored[Math.floor((n * (ROWS - 1)) / (CHANGES - 1))] as RecordRow;
    const input = { typeId: DEAL, id: row.id, expectedVersion: row.version };
    const values = { [NAME]: `${MARKER} changed ${n}` };
    const changed = await byColleague('records.update', { ...input, values });
    const committed = performance.now();
    const answer = await wire.api.changes.since({ cursor });
    cursor = answer.cursor;
    answers.handle(answer);
    await vi.waitUntil(async () => {
      const manifest = await sets.manifest(DEAL);
      return manifest?.ids.find((entry) => entry.id === row.id)?.version === changed.version;
    }, WAIT);
    times.push(performance.now() - committed);
    const now = (await binding.source.workingSet(DEAL))?.find((r) => r.id === row.id);
    expect(now?.values[NAME]).toBe(values[NAME]);
  }
  answers.stop();
  await device.close();

  const storedMs = Math.round(Math.max(...times));
  const result = {
    rows: stored.length,
    downloadMs,
    changes: times.length,
    storedMs,
    pollMs: FEED_ACTIVE_MS,
    changeMs: storedMs + FEED_ACTIVE_MS,
  };
  console.log(`KV5 ${JSON.stringify(result)}`);
});
