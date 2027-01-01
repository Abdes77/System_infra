// What the planner gives to other parts: two functions and their types, and a brief that needs no
// run, no key of ours and no model, and writes nothing.
import type { Actor, JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { afterAll, describe, expect, expectTypeOf, it } from 'vitest';
import * as brief from '../../../src/advertising/planner/brief.ts';
import type {
  AdBrief,
  BusinessFact,
  BusinessKnowledge,
} from '../../../src/advertising/planner/index.ts';
import * as planner from '../../../src/advertising/planner/index.ts';
import * as knowledge from '../../../src/advertising/planner/knowledge.ts';
import {
  patchPlannerState,
  readPlannerState,
  saveStaffValues,
} from '../../../src/advertising/planner/state.ts';
import { archiveItem, createItem } from '../../../src/knowledge/items.ts';
import { runtimeReader } from '../../../src/middleware/tenant-state.ts';
import { asMigrator, inChange, type KnowledgeTenant } from '../../knowledge/support.ts';
import { storeBusiness } from './support.ts';

const NOW = '2026-12-10T08:00:00.000Z';
const tenants: string[] = [];
afterAll(async () => {
  for (const tenantId of tenants) await purgeTenant(tenantId);
}, 60_000);

const ENTITY = {
  name: 'Tidewell Plumbing',
  legalName: 'Tidewell Plumbing LLC',
  country: 'US',
  address: { city: 'Tampa', region: 'FL' },
};
async function store(entity: typeof ENTITY | null): Promise<KnowledgeTenant> {
  const t = await storeBusiness('adidx', { entity, website: null, pages: [], facts: [] });
  tenants.push(t.tenantId);
  return t;
}
/** As a run leaves it at its end. */
const leave = (t: KnowledgeTenant, areas: JsonObject[]) =>
  inChange(t.db, (tx) => patchPlannerState(tx, () => ({ last: { areas } }), NOW));
const cities = ({ where }: AdBrief) => where.map(({ city }) => city);

it('exports these and nothing else', () => {
  expect(Object.keys(planner).sort()).toEqual(['gatherBrief', 'readBusiness']);
  expect(planner.gatherBrief).toBe(brief.gatherBrief);
  expect(planner.readBusiness).toBe(knowledge.readBusiness);
  expectTypeOf<AdBrief>().toEqualTypeOf<brief.AdBrief>();
  expectTypeOf<BusinessFact>().toEqualTypeOf<knowledge.BusinessFact>();
  expectTypeOf<BusinessKnowledge>().toEqualTypeOf<knowledge.BusinessKnowledge>();
});

describe('gatherBrief', () => {
  it('of a tenant with nothing: empty texts and lists, and nothing is written', async () => {
    const t = await store(null);
    const [workspace] = (await planner.gatherBrief(t.db)).brands;
    expect(await planner.gatherBrief(t.db)).toEqual({
      ...{ what: '', where: [], customers: 'people nearby', goal: 'leads', language: 'und' },
      ...{ websiteUrl: '', offer: null, phone: null, proven: [], brands: [workspace] },
      ...{ otherBrands: [], categories: [], fileIds: [] },
      sources: { customers: 'guess', goal: 'guess', brands: 'organization' },
    });
    const [rows] = await asMigrator<{ n: number }>(
      t,
      `select ((select count(*) from tenant.ads_planner_state where tenant_id = $1::uuid)
             + (select count(*) from tenant.ads_briefs where tenant_id = $1::uuid))::int as n`,
    );
    expect(rows?.n).toBe(0);
  });

  it('needs no key of advertising', async () => {
    const t = await store(ENTITY);
    const features = (await runtimeReader().get(t.tenantId))?.features ?? [];
    expect([...features].filter((key) => key.startsWith('advertising.'))).toEqual([]);
    expect((await planner.gatherBrief(t.db)).where).toHaveLength(1);
  });

  it('takes the places the last run proved for as long as the facts prove them', async () => {
    const t = await store(ENTITY);
    const make = (content: string) =>
      createItem(t.db, t.actor(), { category: 'service_area', title: 'Service area', content });
    const [kept, archived, changed] = [
      await make('We serve Brandon.'),
      await make('We serve Riverview.'),
      await make('We serve Lakeland.'),
    ];
    expect(cities(await planner.gatherBrief(t.db))).toEqual(['Tampa']);

    const area = (factId: string, city: string) => ({
      ...{ factId, quote: `We serve ${city}`, region: null, city, postalCode: null },
    });
    const areas = [
      area(kept.id, 'Brandon'),
      area(archived.id, 'Riverview'),
      area(changed.id, 'Lakeland'),
    ];
    await leave(t, areas);
    const after = await planner.gatherBrief(t.db);
    expect(cities(after)).toEqual(['Tampa', 'Brandon', 'Riverview', 'Lakeland']);
    expect(after.where[1]?.region).toBe('Florida');

    await archiveItem(t.db, t.actor(), {
      ...{ id: archived.id, expectedVersion: archived.version, archived: true },
    });
    // The fact was changed since: by hand here, as the store would leave it.
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.knowledge_items set content = 'We no longer serve Lakeland.'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, changed.id],
      ),
    );
    expect(cities(await planner.gatherBrief(t.db))).toEqual(['Tampa', 'Brandon']);
  });

  it('takes what staff set, and another tenant has none of it', async () => {
    const [t, other] = [await store(ENTITY), await store(ENTITY)];
    const staff: Actor = { userId: null, staffId: newId(), requestId: 'planner-index-test' };
    await saveStaffValues(t.db, staff, {
      values: { phone: '+1 813 555 0142', goal: 'calls', offer: null },
      media: [{ fileId: 'a-file', use: 'logo', ratio: '1:1' }],
      ...{ expectedVersion: (await readPlannerState(t.db)).version, now: NOW },
    });
    expect(await planner.gatherBrief(t.db)).toMatchObject({
      ...{ phone: '+1 813 555 0142', goal: 'calls', offer: null, fileIds: ['a-file'] },
      sources: { phone: 'staff', goal: 'staff', fileIds: 'staff' },
    });
    expect(await planner.gatherBrief(other.db)).toMatchObject({
      ...{ phone: null, goal: 'leads', fileIds: [] },
    });
  });
});
