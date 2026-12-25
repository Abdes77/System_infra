// KD2: no gap and no duplicate in a series numbered at posting (step T15DS09; docs/design/part-15.md
// D8). 200 drafts of one company are posted at once over the real connections of the tenant pool,
// each in one change (document locked, number taken, columns written), and 20 of them fail after they
// took their number: the 180 others get exactly the numbers 1 to 180. Then the same with two
// companies at once. Each case has a tenant of its own.
import type { TestTenant } from '@erp/db';
import { purgeTenant } from '@erp/db/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { newEntity } from '../../../db/test/documents/support.ts';
import {
  BY_FISCAL_YEAR,
  type DocumentWorld,
  documentWorld,
  numberAt,
  postNumbered,
  scopesOf,
} from './support.ts';

/**
 * 400 transactions a company take 2 to 5 s with this file alone, which is the default limit of a
 * case; beside the other suites a case takes several times that.
 */
const CASE_MS = 30_000;
const DRAFTS = 200;
/** Every tenth posting fails: 20 of 200, spread over the run. */
const fails = (i: number): boolean => i % 10 === 4;
const POSTED = 180;

const tenants: TestTenant[] = [];
afterEach(async () => {
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

const numberOf = (n: number): string => `INV-2026-${String(n).padStart(6, '0')}`;

/** Posts `DRAFTS` drafts of each entity at once: the outcomes, the numbers given back, the time. */
async function postAll(w: DocumentWorld, entities: string[]) {
  const drafts = (
    await Promise.all(
      entities.map((entity) =>
        Promise.all(Array.from({ length: DRAFTS }, () => w.draft({ legal_entity: entity }))),
      ),
    )
  ).flatMap((ids, e) =>
    ids.map((id, i) => ({ id, entity: entities[e] as string, fails: fails(i) })),
  );
  // In the order the drafts were made, so the postings of two entities meet in the pool.
  drafts.sort((a, b) => a.id.localeCompare(b.id));
  /** The numbers the failing postings had taken. */
  const lost: string[] = [];
  const started = performance.now();
  const outcomes = await Promise.allSettled(
    drafts.map((draft) =>
      postNumbered(w, draft.id, {
        before: (value) => {
          if (!draft.fails) return;
          lost.push(value);
          throw new Error('the posting failed after its number');
        },
      }),
    ),
  );
  const seconds = (performance.now() - started) / 1000;
  return { drafts: drafts.map((d, i) => ({ ...d, outcome: outcomes[i] })), lost, seconds };
}

/** The stored state and number of the invoices of an entity. */
const stored = (w: DocumentWorld, entity: string) =>
  w.owner((c) =>
    c.query<{ status: string; number: string | null }>(
      `select status, number from tenant.rt_invoice where legal_entity_id = $1::uuid
        order by number nulls last`,
      [entity],
    ),
  );

/** Exactly 1 to 180 posted, 20 drafts without a number. */
async function expectSeries(w: DocumentWorld, entity: string) {
  const rows = await stored(w, entity);
  const posted = rows.filter((r) => r.status === 'posted');
  expect(posted.map((r) => r.number)).toEqual(
    Array.from({ length: POSTED }, (_, i) => numberOf(i + 1)),
  );
  const drafts = rows.filter((r) => r.status === 'draft');
  expect(drafts).toEqual(
    Array.from({ length: DRAFTS - POSTED }, () => ({ status: 'draft', number: null })),
  );
}

describe('a series numbered at posting has no gap and no duplicate', () => {
  const run = async (companies: number) => {
    const w = await documentWorld(tenants, numberAt(BY_FISCAL_YEAR));
    const entities = [w.entity];
    while (entities.length < companies) {
      entities.push(await w.owner((c) => newEntity(c, w.tenant.tenantId)));
    }
    const { drafts, lost, seconds } = await postAll(w, entities);
    for (const { fails: failed, outcome } of drafts) {
      if (failed) {
        expect(outcome).toMatchObject({
          status: 'rejected',
          reason: { message: 'the posting failed after its number' },
        });
      } else expect(outcome?.status).toBe('fulfilled');
    }
    expect(lost).toHaveLength(companies * (DRAFTS - POSTED));
    for (const entity of entities) await expectSeries(w, entity);
    expect(await scopesOf(w)).toEqual(
      Object.fromEntries(entities.map((e) => [`FY2026|${e}`, POSTED + 1])),
    );
    console.info(
      `KD2: ${companies} company(ies), ${companies * POSTED} posted, ${lost.length} failed after ` +
        `their number, ${numberOf(1)} to ${numberOf(POSTED)} each, ${seconds.toFixed(1)} s`,
    );
  };

  it('KD2 parallel: 200 postings of one company at once, 20 of them fail', () => run(1), CASE_MS);

  it('KD2 parallel: the same with two companies at once', () => run(2), CASE_MS);
});
