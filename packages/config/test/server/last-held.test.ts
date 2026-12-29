// What `applyDraftOps` gives its check to judge an operation by, besides the draft and its layers
// (configuration.md §7.12; TUI02-F1): `published`, the document of the published version with
// whole bodies, and `lastHeld`, the object an id last was in the versions of the tenant: in the
// newest version that has it, by that version's own document or else by a template layer it
// pinned. Both are read under the lock of the write, are the same in both storages and after a
// move between them, and never show what another tenant holds. The check may be asynchronous. The
// check of `publish` and `rollback` is given the same `lastHeld` (§7.3; TUI02-F2).
import { newId } from '@erp/db/id';
import { afterAll, describe, expect, it } from 'vitest';
import type { ConfigDoc, ConfigObject, DraftOp, Pin } from '../../src/index.ts';
import { toDocuments, toRows } from '../../src/server/convert.ts';
import {
  applyDraftOps,
  commitVersion,
  type DraftOpsTarget,
  getDraft,
  getPublished,
  listVersions,
  type PublishCheck,
  publish,
  rollback,
} from '../../src/server/index.ts';
import {
  publishVersion,
  purgeTenants,
  staffActor,
  type Tenant,
  tenantWith,
} from '../contract/helpers.ts';

afterAll(() => purgeTenants());

const bodyOf = (name: string) => ({
  name: { en: name },
  pluralName: { en: 'Ts' },
  storage: 'json',
});
const type = (id: string, name: string, prefix = 'x_'): ConfigObject =>
  ({
    id,
    kind: 'record_type',
    key: `${prefix}t${id.slice(-8)}`,
    rev: 1,
    body: bodyOf(name),
  }) as never;
const add = (id: string, name: string): DraftOp => {
  const { rev: _rev, ...object } = type(id, name);
  return { op: 'add', object } as DraftOp;
};
const update = (id: string, name: string): DraftOp =>
  ({ op: 'update', id, body: bodyOf(name) }) as DraftOp;
const remove = (id: string): DraftOp => ({ op: 'remove', id });
const docOf = (...objects: ConfigObject[]): ConfigDoc => ({ schemaVersion: 1, objects }) as never;

const stop = new Error('stop');
/** What the check of a write of the tenant is given; the write is then refused. */
async function target(t: Tenant): Promise<DraftOpsTarget> {
  let got: DraftOpsTarget | undefined;
  const before = await getDraft(t.db);
  await expect(
    applyDraftOps(
      t.db,
      staffActor,
      { expectedRev: before?.rev ?? 0, ops: [add(newId(), 'Probe')] },
      (given) => {
        got = given;
        throw stop;
      },
    ),
  ).rejects.toBe(stop);
  return got as DraftOpsTarget;
}
/** The names of the objects `lastHeld` answers with inside a write of the tenant, by id. */
async function lastHeld(t: Tenant, ids: string[]): Promise<Record<string, string>> {
  let got: Map<string, { kind: string; body: unknown }> | undefined;
  const before = await getDraft(t.db);
  await expect(
    applyDraftOps(
      t.db,
      staffActor,
      { expectedRev: before?.rev ?? 0, ops: [add(newId(), 'Probe')] },
      async (given) => {
        got = await given.lastHeld?.(ids);
        throw stop;
      },
    ),
  ).rejects.toBe(stop);
  expect(got, 'the store gives lastHeld').toBeInstanceOf(Map);
  return Object.fromEntries(
    [...(got ?? [])].map(([id, o]) => {
      expect(o.kind).toBe('record_type');
      return [id, (o.body as { name: { en: string } }).name.en];
    }),
  );
}
async function draftWith(t: Tenant, ops: DraftOp[]) {
  const before = await getDraft(t.db);
  const d = await applyDraftOps(t.db, staffActor, { expectedRev: before?.rev ?? 0, ops });
  return { baseVersion: d.baseVersion, expectedRev: d.rev };
}
const published = async (t: Tenant, ops: DraftOp[]) =>
  publish(t.db, staffActor, await draftWith(t, ops));
/** The tenant moved onto other pins; entries over objects those pins no longer have are dropped. */
async function upgrade(t: Tenant, pins: Pin[], gone: string[] = []) {
  const head = await getPublished(t.db);
  if (!head) throw new Error('nothing is published');
  const objects = (head.doc.objects as ConfigObject[]).filter((o) => !gone.includes(o.id));
  await commitVersion(t.db, staffActor, {
    source: 'upgrade',
    expectedVersion: head.version,
    pins,
    doc: { ...head.doc, objects },
  });
}

describe.each([1, 2] as const)(
  'what the check of applyDraftOps is given, storage %i',
  (storage) => {
    it('lastHeld gives the newest body a version had under an id, and nothing for an id no version had', async () => {
      const template = newId();
      const [layered, kept, unpinned] = [newId(), newId(), newId()];
      await publishVersion(
        template,
        1,
        docOf(type(layered, 'Layered', ''), type(kept, 'Kept', '')),
      );
      await publishVersion(template, 2, docOf(type(kept, 'Kept', '')));
      await publishVersion(
        template,
        3,
        docOf(type(kept, 'Kept', ''), type(unpinned, 'Unpinned', '')),
      );
      const pin = (version: number): Pin[] => [{ templateId: template, version }];
      const [own, early, theirs, drafted] = [newId(), newId(), newId(), newId()];

      const t = await tenantWith(docOf(type(own, 'Own 1'), type(early, 'Early')), pin(1), storage);
      const other = await tenantWith(docOf(type(theirs, 'Theirs')), pin(3), storage);
      await published(other, [remove(theirs)]);

      // Several versions of one object, then gone; another gone long before; a layer left behind.
      await published(t, [remove(early)]);
      await published(t, [update(own, 'Own 2')]);
      await published(t, [update(own, 'Own 3')]);
      await published(t, [remove(own)]);
      await upgrade(t, pin(2));
      await published(t, [add(newId(), 'Later')]);
      // Only ever in a draft: no version had it.
      await draftWith(t, [add(drafted, 'Drafted')]);

      expect(await lastHeld(t, [own, early, layered, theirs, unpinned, drafted, newId()])).toEqual({
        [own]: 'Own 3',
        [early]: 'Early',
        [layered]: 'Layered',
      });
      // Asked for nothing, or for what is no id, it answers with nothing.
      expect(await lastHeld(t, [])).toEqual({});
      expect(await lastHeld(t, ['no id', own.toUpperCase()])).toEqual({});
      // The other tenant sees its own history only.
      expect(await lastHeld(other, [own, early, theirs, unpinned])).toEqual({
        [theirs]: 'Theirs',
        [unpinned]: 'Unpinned',
      });
    }, 60_000);

    it('lastHeld gives the changed body of a template object whole, and the template’s once the change was given up', async () => {
      const template = newId();
      const [changed, givenUp, hidden, dropped] = [newId(), newId(), newId(), newId()];
      await publishVersion(
        template,
        1,
        docOf(
          type(changed, 'Template A', ''),
          type(givenUp, 'Template B', ''),
          type(hidden, 'Template C', ''),
          type(dropped, 'Template D', ''),
        ),
      );
      await publishVersion(template, 2, docOf());
      const pin = (version: number): Pin[] => [{ templateId: template, version }];
      const t = await tenantWith(docOf(), pin(1), storage);
      await published(t, [
        update(changed, 'Tenant A'),
        update(givenUp, 'Tenant B'),
        remove(hidden),
        update(dropped, 'Tenant D'),
      ]);
      await published(t, [{ op: 'restore', id: givenUp }, remove(dropped)]);
      const want = {
        [changed]: 'Tenant A',
        [givenUp]: 'Template B',
        // Removed by the tenant since its first change: the layer's body is all that is known.
        [hidden]: 'Template C',
        // Changed, then removed: the change is the last body the tenant had, not the layer's.
        [dropped]: 'Tenant D',
      };
      const ids = [changed, givenUp, hidden, dropped];
      // While the layer still has them, and after it lost them.
      expect(await lastHeld(t, ids)).toEqual(want);
      await published(t, [add(newId(), 'Later')]);
      expect(await lastHeld(t, ids)).toEqual(want);
      await upgrade(t, pin(2), ids);
      expect(await lastHeld(t, ids)).toEqual(want);
    }, 60_000);

    it('published is the published document with whole bodies, whatever the draft holds', async () => {
      const template = newId();
      const [below, own] = [newId(), newId()];
      await publishVersion(template, 1, docOf(type(below, 'Template', '')));
      const t = await tenantWith(
        docOf(type(own, 'Own')),
        [{ templateId: template, version: 1 }],
        storage,
      );
      await published(t, [update(below, 'Changed')]);
      const names = (doc: ConfigDoc | undefined) =>
        Object.fromEntries(
          (doc?.objects ?? []).map((o) => [
            o.id,
            (o as { body?: { name: { en: string } } }).body?.name.en,
          ]),
        );
      const want = { [below]: 'Changed', [own]: 'Own' };
      // Without an open draft, and with one that changed and removed what is published.
      expect(names((await target(t)).published)).toEqual(want);
      await draftWith(t, [update(below, 'Draft'), remove(own)]);
      const given = await target(t);
      expect(names(given.published)).toEqual(want);
      expect(names(given.doc)).toEqual({ [below]: 'Draft' });
    }, 60_000);

    it('waits for a check that answers later: what it refuses is not written, what it lets pass is', async () => {
      const template = newId();
      await publishVersion(template, 1, docOf());
      const t = await tenantWith(docOf(), [{ templateId: template, version: 1 }], storage);
      const id = newId();
      const late = <T>(value: () => T) =>
        new Promise<T>((done, fail) =>
          setTimeout(() => {
            try {
              done(value());
            } catch (error) {
              fail(error);
            }
          }, 20),
        );
      const before = await getDraft(t.db);
      await expect(
        applyDraftOps(
          t.db,
          staffActor,
          { expectedRev: before?.rev ?? 0, ops: [add(id, 'New')] },
          () =>
            late(() => {
              throw stop;
            }),
        ),
      ).rejects.toBe(stop);
      expect(await getDraft(t.db)).toEqual(before);
      let asked = false;
      const view = await applyDraftOps(
        t.db,
        staffActor,
        { expectedRev: before?.rev ?? 0, ops: [add(id, 'New')] },
        () =>
          late(() => {
            asked = true;
          }),
      );
      expect(asked).toBe(true);
      expect(view.doc.objects.map((o) => o.id)).toContain(id);
    }, 60_000);
  },
);

describe.each([1, 2] as const)(
  'what the check of publish and rollback is given (TUI02-F2), storage %i',
  (storage) => {
    it('lastHeld answers as in a draft, also after a move; a check that refuses writes nothing', async () => {
      const template = newId();
      const layered = newId();
      await publishVersion(template, 1, docOf(type(layered, 'Layered', '')));
      await publishVersion(template, 2, docOf());
      const [own, never] = [newId(), newId()];
      const pins = [{ templateId: template, version: 1 }];
      const t = await tenantWith(docOf(type(own, 'Own 1')), pins, storage);
      await published(t, [update(own, 'Own 2')]);
      await published(t, [remove(own)]);
      await upgrade(t, [{ templateId: template, version: 2 }]);

      const asked = async (write: 'publish' | 'rollback') => {
        const names: Record<string, string> = {};
        const check: PublishCheck = async ({ lastHeld: ask }) => {
          for (const [id, o] of await ask([own, layered, never])) {
            names[id] = (o.body as { name: { en: string } }).name.en;
          }
          throw stop;
        };
        const input = write === 'publish' ? await draftWith(t, [add(newId(), 'New')]) : null;
        const before = [await listVersions(t.db), await getDraft(t.db)];
        const run = input
          ? publish(t.db, staffActor, input, check)
          : rollback(t.db, staffActor, { toVersion: 1 }, check);
        await expect(run).rejects.toBe(stop);
        expect([await listVersions(t.db), await getDraft(t.db)]).toEqual(before);
        return names;
      };
      const want = { [own]: 'Own 2', [layered]: 'Layered' };
      expect(await asked('rollback')).toEqual(want);
      expect(await asked('publish')).toEqual(want);
      if (storage === 1) await toRows(t.db);
      else await toDocuments(t.db);
      expect(await asked('rollback')).toEqual(want);
    }, 60_000);
  },
);

describe('lastHeld after a move between the storages', () => {
  it('finds the newest body in the form each version was written in', async () => {
    const template = newId();
    await publishVersion(template, 1, docOf());
    const [a, b, c] = [newId(), newId(), newId()];
    const t = await tenantWith(docOf(type(a, 'A 1')), [{ templateId: template, version: 1 }]);
    await published(t, [update(a, 'A 2')]);
    await published(t, [remove(a)]);
    expect(await lastHeld(t, [a, b, c])).toEqual({ [a]: 'A 2' });

    // Storage 2: one object added, changed and removed there; the first one back and changed.
    await toRows(t.db);
    await published(t, [add(b, 'B 1')]);
    await published(t, [update(b, 'B 2'), add(a, 'A 3')]);
    await published(t, [remove(b), remove(a)]);
    expect(await lastHeld(t, [a, b, c])).toEqual({ [a]: 'A 3', [b]: 'B 2' });

    // Back in storage 1: the same, and what is added and removed here.
    await toDocuments(t.db);
    expect(await lastHeld(t, [a, b, c])).toEqual({ [a]: 'A 3', [b]: 'B 2' });
    await published(t, [add(c, 'C 1'), add(b, 'B 3')]);
    await published(t, [remove(c), remove(b)]);
    expect(await lastHeld(t, [a, b, c])).toEqual({ [a]: 'A 3', [b]: 'B 3', [c]: 'C 1' });

    // And in storage 2 once more.
    await toRows(t.db);
    expect(await lastHeld(t, [a, b, c])).toEqual({ [a]: 'A 3', [b]: 'B 3', [c]: 'C 1' });
  }, 60_000);
});
