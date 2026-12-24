// The KOF5 harness (T21CS14a; docs/design/part-21.md section 9, KV5; SPEC Q21.56), against the real
// server with the runtime's own binding and working sets:
//  - the download: from the start of offline use on a device that keeps nothing until the 2,000 rows
//    of the working set are sealed and stored (the re-check, the policy and ten pages of
//    `records.list` included);
//  - the feed: a colleague's change of a row of the set, from its commit until the new row is stored.
//    `changes.since` is asked every `POLL_MS` and each answer handed to the binding as the runtime's
//    poller does; the feed names a change a moment after its commit, which counts. The poll period
//    of an active user (`FEED_ACTIVE_MS`) is added by tools/kpi/offline.mjs from `periodMs`, as if the
//    change always just missed a poll. `CHANGES` changes, one after another; the slowest counts.
// Prints one line `KV5 {json}`; tools/kpi/offline.mjs runs it (`pnpm kpi:offline`) and judges it.
// `pnpm test` does not collect it: its name holds no `.test.`.
import { performance } from 'node:perf_hooks';
import type { RecordRow } from '@erp/records/model';
import { expect, it, vi } from 'vitest';
import { createFeedAnswers, FEED_ACTIVE_MS } from '../../../runtime/src/data/feed.ts';
import type { WorkingSets } from '../../../runtime/src/offline-app/workset.ts';
import { DEAL, NAME } from '../procedures/support.ts';
import { deal, enrolledDevice, inBatches, offlineTenant } from './kv-device.ts';

const ROWS = 2000;
const CHANGES = 10;
const POLL_MS = 100;
/** Longer than either target, so that a miss is a reading. */
const GIVE_UP_MS = 60_000;

it('KOF5: a working set of 2,000 rows, and a colleague changing its rows', async () => {
  const tenant = await offlineTenant(ROWS);
  const { w, byColleague } = tenant;
  await inBatches(Array.from({ length: ROWS }), (_, n) =>
    byColleague('records.create', { typeId: DEAL, values: deal(`deal ${n}`, n) }),
  );
  const { api, workingSets, openTab } = await enrolledDevice(tenant);
  expect(await workingSets.typeIds()).toEqual([]);

  /** When the set was stored, and when each new version of a row was (`<id> <version>`). */
  let downloadedAt = 0;
  const storedAt = new Map<string, number>();
  const watched: WorkingSets = {
    ...workingSets,
    async syncAll(...args) {
      const done = await workingSets.syncAll(...args);
      if (done.downloaded.includes(DEAL)) downloadedAt ||= performance.now();
      return done;
    },
    async replaceRows(typeId, changed, ...rest) {
      const written = await workingSets.replaceRows(typeId, changed, ...rest);
      const at = performance.now();
      if (written) for (const { id, version } of changed) storedAt.set(`${id} ${version}`, at);
      return written;
    },
  };
  const until = (what: string, check: () => unknown) =>
    vi.waitUntil(check, { timeout: GIVE_UP_MS, interval: 5 }).catch(() => {
      throw new Error(`never: ${what}`);
    });

  // ---- the download ----
  const started = performance.now();
  const { binding, client, stop } = await openTab(watched);
  const answers = createFeedAnswers({ client, tenantId: w.tenantId, onVersions: () => {} });
  try {
    await until('the working set is stored', () => downloadedAt > 0);
    const downloadMs = downloadedAt - started;
    const kept = (await binding.source.workingSet(DEAL)) ?? [];
    const manifest = await workingSets.manifest(DEAL);
    const sealedBytes = await workingSets.bytes();

    // ---- the feed ----
    let { cursor } = await api.changes.since({ cursor: null });
    const times: number[] = [];
    for (let n = 0; n < CHANGES; n++) {
      const row = kept[n * Math.floor(kept.length / CHANGES)] as RecordRow;
      const name = `changed ${n}`;
      const { id, version } = await byColleague('records.update', {
        typeId: DEAL,
        id: row.id,
        expectedVersion: row.version,
        values: { [NAME]: name },
      });
      const committed = performance.now();
      for (let named = false; !named; ) {
        if (performance.now() - committed > GIVE_UP_MS) throw new Error('never: named by the feed');
        const answer = await api.changes.since({ cursor });
        cursor = answer.cursor;
        named = answer.types.some((t) => t.typeId === DEAL && t.ids.includes(id));
        answers.handle(answer);
        if (!named) await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      }
      await until('the changed row is stored', () => storedAt.has(`${id} ${version}`));
      times.push((storedAt.get(`${id} ${version}`) as number) - committed);
      const stored = (await workingSets.rows(DEAL))?.find((r) => r.id === id);
      expect(stored?.version).toBe(version);
      expect(stored?.values[NAME]).toBe(name);
    }

    const result = {
      rows: new Set(kept.map((row) => row.id)).size,
      cut: manifest?.cut,
      sealedBytes,
      downloadMs: Math.round(downloadMs),
      changes: times.length,
      storedMs: Math.round(Math.max(...times)),
      periodMs: FEED_ACTIVE_MS,
    };
    console.log(`KV5 ${JSON.stringify(result)}`);
  } finally {
    answers.stop();
    await stop();
  }
}, 300_000);
