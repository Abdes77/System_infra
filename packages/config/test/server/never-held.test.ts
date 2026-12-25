// `neverHeld` of a publish check (configuration.md §7.3; T12DS06, second review): an id counts as
// held when any version of the tenant ever had it, in a document of storage 1, in a row of storage
// 2 or in a template layer some version pinned, also when it is gone since; what another tenant or
// an unpinned template holds does not count. The same after the tenant moved between the storages.
import { newId } from '@erp/db/id';
import { afterAll, describe, expect, it } from 'vitest';
import {
  type ConfigDoc,
  type ConfigObject,
  type DraftOp,
  effectiveConfig,
  type Pin,
} from '../../src/index.ts';
import { toDocuments, toRows } from '../../src/server/convert.ts';
import {
  applyDraftOps,
  commitVersion,
  discardDraft,
  getDraft,
  getPublished,
  type PastStack,
  publish,
} from '../../src/server/index.ts';
import { lastFieldsIn } from '../../src/server/last-fields.ts';
import { layersOf } from '../../src/server/tenant-store.ts';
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

// `lastFields` (§7.3): the newest versions that held an id as a field, in both forms.
describe('lastFields', () => {
  const field = (id: string, typeId: string, name: string, prefix = 'x_'): ConfigObject =>
    ({
      id,
      kind: 'field',
      key: `${prefix}f${id.slice(-8)}`,
      rev: 1,
      body: { typeId, type: 'text', name: { en: name }, order: 1 },
    }) as ConfigObject;
  const adding = ({ rev: _rev, ...object }: ConfigObject): DraftOp =>
    ({ op: 'add', object }) as DraftOp;
  const renaming = (o: ConfigObject): DraftOp =>
    ({ op: 'update', id: o.id, body: (o as { body: unknown }).body }) as DraftOp;
  const removing = (id: string): DraftOp => ({ op: 'remove', id });
  const write = async (t: Tenant, ...ops: DraftOp[]) =>
    publish(t.db, staffActor, await draftWith(t, ops));

  /** By id, the names the field has in the stacks `lastFields` gives, in their order. */
  async function lastNames(t: Tenant, ids: string[]): Promise<Record<string, string[]>> {
    const stop = new Error('stop');
    let got = new Map<string, PastStack[]>();
    const view = await draftWith(t, [add(newId())]);
    await expect(
      publish(t.db, staffActor, view, async (input) => {
        got = await input.lastFields([...ids, 'no id']);
        throw stop;
      }),
    ).rejects.toBe(stop);
    const { rev } = (await getDraft(t.db)) as { rev: number };
    await discardDraft(t.db, staffActor, { expectedRev: rev });
    return Object.fromEntries(
      [...got].map(([id, stacks]) => [
        id,
        stacks.map((stack) => {
          const found = effectiveConfig(stack).objects.find((o) => o.id === id);
          return found?.kind === 'field' ? String(found.body.name.en) : `no field: ${found?.kind}`;
        }),
      ]),
    );
  }

  it('gives the newest of them for each record type, past every other object under the id', async () => {
    const [here, there, id, kept, never] = [newId(), newId(), newId(), newId(), newId()];
    const t = await tenantWith(docOf(type(here), type(there), field(kept, here, 'kept 1')), []);
    const asked = () => lastNames(t, [id, kept, here, never]);
    await write(t, adding(field(id, here, 'first')));
    await write(t, renaming(field(id, here, 'second')), renaming(field(kept, here, 'kept 2')));
    await write(t, removing(id));
    expect(await asked()).toEqual({ [id]: ['second'], [kept]: ['kept 2'] });
    await write(t, add(id));
    await write(t, removing(id));
    expect(await asked()).toEqual({ [id]: ['second'], [kept]: ['kept 2'] });

    await toRows(t.db);
    expect(await asked()).toEqual({ [id]: ['second'], [kept]: ['kept 2'] });
    await write(t, adding(field(id, there, 'moved')));
    await write(t, removing(id));
    await write(t, add(id));
    await write(t, removing(id));
    expect(await asked()).toEqual({ [id]: ['moved', 'second'], [kept]: ['kept 2'] });
    await toDocuments(t.db);
    await write(t, adding(field(id, here, 'third')));
    await write(t, removing(id));
    expect(await asked()).toEqual({ [id]: ['third', 'moved'], [kept]: ['kept 2'] });
  }, 60_000);

  it('reads the fields of a template as well, changed or taken away by the workspace', async () => {
    const [template, deal, given] = [newId(), newId(), newId()];
    const layer = (name: string) => docOf(type(deal, ''), field(given, deal, name, ''));
    await publishVersion(template, 1, layer('given'));
    await publishVersion(template, 2, docOf(type(deal, '')));
    const pin = (version: number): Pin[] => [{ templateId: template, version }];
    for (const move of [toRows, toDocuments]) {
      const t = await tenantWith(docOf(), pin(1));
      await move(t.db);
      const asked = () => lastNames(t, [given]);
      expect(await asked()).toEqual({ [given]: ['given'] });
      await write(t, removing(given));
      expect(await asked()).toEqual({ [given]: ['given'] });
      await write(t, { op: 'restore', id: given } as DraftOp);
      await write(t, renaming(field(given, deal, 'renamed')));
      await write(t, removing(given));
      expect(await asked()).toEqual({ [given]: ['renamed'] });
      const { version } = (await getPublished(t.db)) as { version: number };
      await commitVersion(t.db, staffActor, {
        source: 'upgrade',
        expectedVersion: version,
        pins: pin(2),
        doc: docOf(),
      });
      expect(await asked()).toEqual({ [given]: ['renamed'] });
    }
  }, 60_000);

  it('asks the database as often for a long history as for a short one', async () => {
    const [deal, id] = [newId(), newId()];
    const t = await tenantWith(docOf(type(deal), field(id, deal, 'gone')), []);
    const { version: ended } = await write(t, removing(id));
    const asked = () =>
      t.db.read(async (tx) => {
        let count = 0;
        const counted = {
          tenantId: t.tenantId,
          query: (...args: Parameters<typeof tx.query>) => {
            count += 1;
            return tx.query(...args);
          },
        } as Parameters<typeof lastFieldsIn>[0];
        const found = await lastFieldsIn(counted, layersOf)([id]);
        return { count, endedBy: found.get(id)?.map((stack) => stack.endedBy) };
      });
    const short = await asked();
    expect(short.endedBy).toEqual([ended]);
    for (let i = 0; i < 12; i++)
      await write(t, renaming({ ...type(deal), rev: i } as ConfigObject));
    expect(await asked()).toEqual(short);
  }, 60_000);
});
