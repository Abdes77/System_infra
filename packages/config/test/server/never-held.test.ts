// `neverHeld` of a publish check (configuration.md §7.3; T12DS06, second review): an id counts as
// held when any version of the tenant ever had it, in a document of storage 1, in a row of storage
// 2 or in a template layer some version pinned, also when it is gone since; what another tenant or
// an unpinned template holds does not count. The same after the tenant moved between the storages.
import { newId } from '@erp/db/id';
import { afterAll, describe, expect, it } from 'vitest';
import type { ConfigDoc, ConfigObject, DraftOp, Pin } from '../../src/index.ts';
import { toDocuments, toRows } from '../../src/server/convert.ts';
import { applyDraftOps, commitVersion, getDraft, publish } from '../../src/server/index.ts';
import {
  publishVersion,
  purgeTenants,
  staffActor,
  type Tenant,
  tenantWith,
} from '../contract/helpers.ts';

afterAll(() => purgeTenants());

const type = (id: string, prefix = 'x_'): ConfigObject =>
  ({
    id,
    kind: 'record_type',
    key: `${prefix}t${id.slice(-8)}`,
    rev: 1,
    body: { name: { en: 'T' }, pluralName: { en: 'Ts' }, storage: 'json' },
  }) as ConfigObject;
/** The operation that adds the type (an added object has no `rev`). */
const add = (id: string): DraftOp => {
  const { rev: _rev, ...object } = type(id);
  return { op: 'add', object } as DraftOp;
};
const docOf = (...objects: ConfigObject[]): ConfigDoc => ({ schemaVersion: 1, objects }) as never;

/** What `neverHeld` answers inside a publish of the tenant, which is then refused. */
async function neverHeld(t: Tenant, ids: string[]): Promise<string[]> {
  const stop = new Error('stop');
  let got: string[] | undefined;
  const view = await draftWith(t, [add(newId())]);
  await expect(
    publish(t.db, staffActor, view, async (input) => {
      got = await input.neverHeld(ids);
      throw stop;
    }),
  ).rejects.toBe(stop);
  return got as string[];
}
async function draftWith(t: Tenant, ops: DraftOp[]) {
  const before = await getDraft(t.db);
  const d = await applyDraftOps(t.db, staffActor, { expectedRev: before?.rev ?? 0, ops });
  return { baseVersion: d.baseVersion, expectedRev: d.rev };
}

describe('neverHeld', () => {
  it('finds an id of every version in both forms and of every layer ever pinned', async () => {
    const template = newId();
    const [gone, kept, unpinned] = [newId(), newId(), newId()];
    await publishVersion(template, 1, docOf(type(gone, ''), type(kept, '')));
    await publishVersion(template, 2, docOf(type(kept, '')));
    await publishVersion(template, 3, docOf(type(kept, ''), type(unpinned, '')));
    const pin = (version: number): Pin[] => [{ templateId: template, version }];

    const [first, second, third, theirs] = [newId(), newId(), newId(), newId()];
    const t = await tenantWith(docOf(type(first)), pin(1));
    await tenantWith(docOf(type(theirs)), pin(1));
    // Off the layer that had `gone`, and without `first`: both are in earlier versions only.
    await commitVersion(t.db, staffActor, {
      source: 'upgrade',
      expectedVersion: 1,
      pins: pin(2),
      doc: docOf(),
    });
    const fresh = [theirs, unpinned].sort();
    const asked = [gone, kept, first, theirs, unpinned];
    expect(await neverHeld(t, asked)).toEqual(fresh);

    // Storage 2: a type added and removed there, beside what storage 1 held.
    await toRows(t.db);
    await publish(t.db, staffActor, await draftWith(t, [add(second)]));
    await publish(t.db, staffActor, await draftWith(t, [{ op: 'remove', id: second }]));
    expect(await neverHeld(t, [...asked, second])).toEqual(fresh);

    // Back in storage 1, once more a type added and removed.
    await toDocuments(t.db);
    await publish(t.db, staffActor, await draftWith(t, [add(third)]));
    await publish(t.db, staffActor, await draftWith(t, [{ op: 'remove', id: third }]));
    expect(await neverHeld(t, [...asked, second, third, 'no id'])).toEqual(fresh);
  }, 60_000);
});

// `lastLive` (§7.3): the newest version that had an object live, in both forms.
describe('lastLive', () => {
  it('gives the stack of the newest version that had each id live, before and after a move', async () => {
    const [kept, gone, never] = [newId(), newId(), newId()];
    const t = await tenantWith(docOf(type(kept)));
    await publish(t.db, staffActor, await draftWith(t, [add(gone)]));
    await publish(t.db, staffActor, await draftWith(t, [{ op: 'remove', id: gone }]));
    const asked = async () => {
      const stop = new Error('stop');
      let got = new Map<string, { doc: unknown }>();
      const view = await draftWith(t, [add(newId())]);
      await expect(
        publish(t.db, staffActor, view, async (input) => {
          got = await input.lastLive([kept, gone, never]);
          throw stop;
        }),
      ).rejects.toBe(stop);
      return [kept, gone, never].map((id) => {
        const doc = got.get(id)?.doc as ConfigDoc | undefined;
        return doc?.objects
          .filter((o) => !('removed' in o))
          .map((o) => o.id)
          .sort();
      });
    };
    const expected = [[kept], [kept, gone].sort(), undefined];
    expect(await asked()).toEqual(expected);
    await toRows(t.db);
    expect(await asked()).toEqual(expected);
  });
});
