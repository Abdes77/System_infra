// K1, the cache of resolved configurations (docs/design/part-04.md 5, cases 3 and 4), through the
// API: tenants A and B hold the same role id on the same shared configuration (so the same
// version number, roles and features), yet `config.resolved` of each returns only its own; and a
// preview between two published requests of one user leaves the published answers free of
// anything of the draft. Each case has a control that shows the data is there to be found.
import './faults.ts';
import type { DraftOp } from '@erp/config';
import { applyDraftOps, discardDraft, getDraft, listVersions, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { callAs } from './api.ts';
import { createWorld, leaksOf, type World } from './world.ts';

const app = testApp();
let w: World;
const PROBE = 'cache-probe-draft-only';

const actor = { userId: null, staffId: null, requestId: 'k1-resolved-cache' };
const pageOp = (key: string, text: string) =>
  ({
    op: 'add',
    object: {
      id: newId(),
      kind: 'page',
      key,
      body: {
        title: { en: text },
        params: [],
        vars: [],
        root: { id: newId(), type: 'text', v: 1, settings: { text: { en: text } } },
      },
    },
  }) as DraftOp;

beforeAll(async () => {
  w = await createWorld(app);
  // B has three published versions and A one: A is brought to B's number, so that a key without
  // the tenant id would be the same string for both (same version, same role id, same features).
  const discarded = await getDraft(w.a.db);
  await discardDraft(w.a.db, actor, { expectedRev: discarded?.rev ?? 0 });
  while (Math.max(...(await listVersions(w.a.db)).map((v) => v.version)) < w.b.ids.latestVersion) {
    const draft = await getDraft(w.a.db);
    const view = await applyDraftOps(w.a.db, actor, {
      expectedRev: draft?.rev ?? 0,
      ops: [pageOp(`x_bump_${newId().slice(-8).replace(/\d/g, 'z')}`, 'A bump page')],
    });
    await publish(w.a.db, actor, { baseVersion: view.baseVersion, expectedRev: view.rev });
  }
  expect(Math.max(...(await listVersions(w.a.db)).map((v) => v.version))).toBe(
    w.b.ids.latestVersion,
  );
  // A page that only A's open draft has, visible to every role: a preview of A shows it.
  const draft = await getDraft(w.a.db);
  await applyDraftOps(w.a.db, actor, {
    expectedRev: draft?.rev ?? 0,
    ops: [pageOp('x_cache_probe', PROBE)],
  });
}, 180_000);

const as = (t: World['a'], cookie = t.owner.cookie) => ({ host: t.ids.host, cookie });
const resolved = async (opts: ReturnType<typeof as>, headers?: Record<string, string>) => {
  const answer = await callAs(app, { ...opts, ...(headers ? { headers } : {}) }, 'config.resolved');
  expect(answer.status, JSON.stringify(answer.data)).toBe(200);
  return answer.data;
};

describe('the cache of resolved configurations', () => {
  it("resolved cache: config.resolved of A and of B, asked in turn, holds only the asker's own", async () => {
    // The same role id, held by users of both tenants; the dual user holds it on A as well.
    const askers = [
      { tenant: w.a, other: w.b, opts: as(w.a) },
      { tenant: w.b, other: w.a, opts: as(w.b) },
      { tenant: w.a, other: w.b, opts: as(w.a, w.dual.onA.cookie) },
      { tenant: w.b, other: w.a, opts: as(w.b) },
      { tenant: w.a, other: w.b, opts: as(w.a) },
      { tenant: w.a, other: w.b, opts: as(w.a) },
      { tenant: w.b, other: w.a, opts: as(w.b) },
    ];
    for (const { tenant, other, opts } of askers) {
      const data = await resolved(opts);
      expect(leaksOf(data, other), `answer to ${tenant.sentinel}`).toEqual([]);
      // Control: the answer does hold the asker's own data.
      expect(JSON.stringify(data)).toContain(tenant.sentinel);
    }
  });

  it('resolved cache: a preview between two published requests leaves the published answers without the draft', async () => {
    for (const first of ['published', 'preview'] as const) {
      const published = () => resolved(as(w.a));
      const preview = () => resolved(as(w.a), { 'x-config-preview': '1' });
      const order =
        first === 'published'
          ? [published, preview, published, preview, published]
          : [preview, published, preview, published];
      for (const ask of order) {
        const data = await ask();
        const text = JSON.stringify(data);
        if (ask === preview) {
          // Control: the preview does show the draft.
          expect(text).toContain(PROBE);
        } else {
          expect(text, 'a published answer holds the draft').not.toContain(PROBE);
          expect(text).toContain(w.a.sentinel);
        }
        expect(leaksOf(data, w.b)).toEqual([]);
      }
    }
  });
});
