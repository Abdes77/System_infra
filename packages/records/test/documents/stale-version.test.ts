// A wrong version tells nobody that a document is posted (step T15IS17a, board 1153; records.md
// §6.9 to §6.11, §6.17). Every case asks the same write of a draft and of a posted document made
// alike, for a writer who sees `status` and for one from whom it is hidden, and compares the whole
// answer: the class, the issues, `fields`, and `current`, which is the row as `get` gives it to that
// writer. After a refusal the row, its history, its audit rows and its links are as they were.
import { type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  ConflictError,
  checkWrite,
  createRecordStore,
  type RecordStore,
  type RecordTypeDef,
  setRecordOwner,
  type TypePolicy,
} from '../../src/index.ts';
import {
  actor,
  byId,
  type DocumentWorld,
  documentWorld,
  fieldOf,
  type Sent,
  typeByKey,
} from './support.ts';

const tenants: TestTenant[] = [];
let w: DocumentWorld;
/** A field of the tenant's own that holds an org unit, on the document and on its line. */
const UNIT = { invoice: newId(), line: newId() };

beforeAll(async () => {
  w = await documentWorld(tenants, (schema) => {
    const own = (id: string) => ({ id, key: 'own_unit', type: 'orgUnit' as const });
    typeByKey(schema, 'invoice').fields.push(own(UNIT.invoice));
    typeByKey(schema, 'invoice_line').fields.push(own(UNIT.line));
  });
}, 60_000);
afterAll(async () => {
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

const rule = (over: Partial<TypePolicy> = {}): TypePolicy => ({
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
  hidden: [],
  readonly: [],
  ...over,
});
/** A person's policy: everything, but the invoice as given. */
const person = (invoice: Partial<TypePolicy> = {}): AccessPolicy => ({
  types: { [w.invoice.id]: rule(invoice) },
  all: rule(),
});
const status = () => fieldOf(w.invoice, 'status').id;
/** For the cases with dozens of writes: 1 to 3 s alone, several times that on a busy machine. */
const CASE_MS = 30_000;

const WRITERS = [
  ['who sees the status', () => person()],
  ['who does not', () => person({ hidden: [status()] })],
] as const;
const depsOf = (policy: AccessPolicy) => ({ db: w.db, schema: w.schema, policy, actor });

const KINDS = ['document', 'line'] as const;
type Kind = (typeof KINDS)[number];
const STATES = ['draft', 'posted'] as const;
type State = (typeof STATES)[number] | 'reversed';
const typeOf = (kind: Kind): RecordTypeDef => (kind === 'document' ? w.invoice : w.line);
/** Two fields of each type that hold free text. */
const TEXTS = {
  document: ['note', 'order_reference'],
  line: ['description', 'tax_code'],
} as const;
const text = (kind: Kind, n: 0 | 1) => fieldOf(typeOf(kind), TEXTS[kind][n]).id;
const unitOf = (kind: Kind) => (kind === 'document' ? UNIT.invoice : UNIT.line);

const bring = async (invoice: string, state: State) => {
  if (state !== 'draft') await w.post(invoice);
  if (state !== 'reversed') return;
  await w.owner(async (c) => {
    await c.query(`select set_config('erp.document_write', 'on', true)`);
    await c.query(`update tenant.rt_invoice set status = 'reversed' where id = $1::uuid`, [
      invoice,
    ]);
  });
};
/**
 * A document with a line in `state`. The record of `kind` was saved twice as a draft, first its
 * first text and then its second, so its version is 3.
 */
async function record(kind: Kind, state: State, between?: (id: string) => Promise<void>) {
  const invoice = await w.draft({ note: 'One' });
  const line = await w.addLine(invoice);
  const id = kind === 'document' ? invoice : line;
  for (const n of [0, 1] as const) {
    const values = { [text(kind, n)]: `Saved ${n}` };
    await w.store.update(typeOf(kind).id, id, { expectedVersion: n + 1, values });
  }
  await between?.(id);
  await bring(invoice, state);
  return { invoice, id };
}

/** Everything a refusal says; `current` is compared with what `get` gives the same person. */
async function told(store: RecordStore, type: RecordTypeDef, id: string, run: Promise<unknown>) {
  let error: unknown;
  try {
    await run;
    return 'done';
  } catch (e) {
    error = e;
  }
  if (error instanceof ValidationError) return error.issues;
  if (error instanceof ConflictError) {
    const now = await store.get(type.id, id);
    expect(now).not.toBeNull();
    expect(error.current).toEqual(now);
    return { conflict: error.fields ?? null };
  }
  return (error as Error).name;
}
/** `told`, and the proof that a refusal wrote nothing. */
async function refused(
  policy: AccessPolicy,
  type: RecordTypeDef,
  id: string,
  run: (store: RecordStore) => Promise<unknown>,
) {
  const store = createRecordStore(depsOf(policy));
  const before = await w.everything(type, id);
  const said = await told(store, type, id, run(store));
  if (said !== 'done') expect(await w.everything(type, id)).toEqual(before);
  return said;
}
const POSTED = (path: string) => [{ path, code: 'document_posted' }];
const STALE = { conflict: null };
const VERSION = { path: 'expectedVersion', code: 'out_of_range' };

const CASES = KINDS.flatMap((kind) =>
  WRITERS.map(([who, policy]) => ({ kind, who, policy: policy as () => AccessPolicy })),
);

describe.each(CASES)('a wrong version of a $kind, for a writer $who', ({ kind, policy }) => {
  /** The answers for a draft and for a posted document: a fresh one of each. */
  const both = async (
    run: (store: RecordStore, type: RecordTypeDef, id: string) => Promise<unknown>,
    between?: (id: string) => Promise<void>,
  ) => {
    const said: unknown[] = [];
    for (const state of STATES) {
      const { id } = await record(kind, state, between);
      said.push(await refused(policy(), typeOf(kind), id, (store) => run(store, typeOf(kind), id)));
    }
    return { draft: said[0], posted: said[1] };
  };
  const alike = (answer: unknown) => ({ draft: answer, posted: answer });
  const save = (expectedVersion: unknown, values: () => Sent) =>
    both((store, type, id) =>
      store.update(type.id, id, { expectedVersion, values: values() } as never),
    );

  it.each([
    ['0', 0, [VERSION]],
    ['1.5', 1.5, [VERSION]],
    ['a text', '3', [VERSION]],
    ['none', undefined, [VERSION]],
    ['one ahead', 4, STALE],
    ['far ahead', 99, STALE],
  ])('stale version: %s', async (_name, version, answer) => {
    expect(await save(version, () => ({ [text(kind, 0)]: 'Other' }))).toEqual(alike(answer));
    expect(
      await both((store, type, id) =>
        store.remove(type.id, id, { expectedVersion: version } as never),
      ),
    ).toEqual(alike(answer));
  });

  it('stale version: behind, and the same field was changed since', async () => {
    expect(await save(1, () => ({ [text(kind, 0)]: 'Other' }))).toEqual(
      alike({ conflict: [text(kind, 0)] }),
    );
  });

  it('stale version: behind, and the history does not say what changed', async () => {
    // Version 4 was written without its history row, as nothing in the store does.
    const lost = (id: string) =>
      w.owner(async (c) => {
        await c.query(`update tenant.${typeOf(kind).table} set version = 4 where id = $1::uuid`, [
          id,
        ]);
      });
    // Only the first text is sent, which version 3 did not change: with its history it would merge.
    const run = (expectedVersion: number) =>
      both(
        (store, type, id) =>
          store.update(type.id, id, { expectedVersion, values: { [text(kind, 0)]: 'Other' } }),
        lost,
      );
    expect(await run(2)).toEqual(alike(STALE));
  });

  it('stale version: more than 50 versions behind', async () => {
    const far = (id: string) =>
      w.owner(async (c) => {
        await c.query(`update tenant.${typeOf(kind).table} set version = 60 where id = $1::uuid`, [
          id,
        ]);
      });
    expect(
      await both(
        (store, type, id) =>
          store.update(type.id, id, { expectedVersion: 3, values: { [text(kind, 0)]: 'Other' } }),
        far,
      ),
    ).toEqual(alike(STALE));
  });

  it('stale version: a remove never merges, however little is behind', async () => {
    for (const expectedVersion of [1, 2]) {
      expect(
        await both((store, type, id) => store.remove(type.id, id, { expectedVersion })),
      ).toEqual(alike(STALE));
    }
  });

  it('stale version: a save that merges is carried out on a draft, so a posted one says why not', async () => {
    expect(await save(2, () => ({ [text(kind, 0)]: 'Other' }))).toEqual({
      draft: 'done',
      posted: POSTED(text(kind, 0)),
    });
  });

  it('right version: the state first, at the first field sent, before a fault of the values', async () => {
    const [first, second] = [text(kind, 0), text(kind, 1)];
    expect(await save(3, () => ({ [first]: 'Other' }))).toEqual({
      draft: 'done',
      posted: POSTED(first),
    });
    expect(await save(3, () => ({ [second]: 5, [first]: 'x' }))).toEqual({
      draft: [{ path: second, code: 'invalid_type' }],
      posted: POSTED(second),
    });
    expect(await save(3, () => ({ [unitOf(kind)]: newId() }))).toEqual({
      draft: [{ path: unitOf(kind), code: 'unknown_org_unit' }],
      posted: POSTED(unitOf(kind)),
    });
    expect(
      await both((store, type, id) => store.remove(type.id, id, { expectedVersion: 3 })),
    ).toEqual({ draft: 'done', posted: POSTED('id') });
  });

  it(
    'stale version: with a value that is refused, the issues of a draft',
    async () => {
      const [first, unit] = [text(kind, 0), unitOf(kind)];
      const broken = { path: first, code: 'invalid_type' };
      for (const version of [1, 2, 9]) {
        expect(await save(version, () => ({ [first]: 5 }))).toEqual(alike([broken]));
        expect(await save(version, () => ({ [unit]: newId() }))).toEqual(
          alike([{ path: unit, code: 'unknown_org_unit' }]),
        );
      }
      expect(await save(0, () => ({ [first]: 5 }))).toEqual(alike([VERSION, broken]));
      if (kind === 'line') return;
      const entity = fieldOf(w.invoice, 'legal_entity').id;
      for (const version of [1, 2, 9]) {
        expect(await save(version, () => ({ [entity]: newId() }))).toEqual(
          alike([{ path: entity, code: 'unknown_entity' }]),
        );
      }
    },
    CASE_MS,
  );

  it(
    'checkWrite: with another version than the stored one the state is left to the write',
    async () => {
      const dry = (values: Sent, more: object) =>
        both((_store, type, id) =>
          checkWrite(depsOf(policy()), {
            action: 'update',
            typeId: type.id,
            id,
            values: values as never,
            ...more,
          }),
        );
      const first = text(kind, 0);
      const broken = [{ path: first, code: 'invalid_type' }];
      for (const expectedVersion of [0, 1.5, 1, 2, 9]) {
        expect(await dry({ [first]: 'Other' }, { expectedVersion })).toEqual(alike('done'));
        expect(await dry({ [first]: 5 }, { expectedVersion })).toEqual(alike(broken));
      }
      for (const more of [{ expectedVersion: 3 }, {}, { expectedVersion: undefined }]) {
        expect(await dry({ [first]: 'Other' }, more)).toEqual({
          draft: 'done',
          posted: POSTED(first),
        });
        expect(await dry({ [first]: 5 }, more)).toEqual({ draft: broken, posted: POSTED(first) });
      }
    },
    CASE_MS,
  );

  it('setRecordOwner: the right version is told the state, any other what a draft is told', async () => {
    const give = (expectedVersion: number, ownerId: string) =>
      both((_store, type, id) =>
        setRecordOwner(depsOf(policy()), type.id, id, { expectedVersion, ownerId }),
      );
    const owner = { path: 'ownerId', code: 'invalid_id' };
    // There is no merge: a version behind is a conflict like one ahead.
    for (const version of [1, 2, 4]) expect(await give(version, newId())).toEqual(alike(STALE));
    expect(await give(9, 'x')).toEqual(alike([owner]));
    expect(await give(0, 'x')).toEqual(alike([VERSION, owner]));
    expect(await give(3, 'x')).toEqual({ draft: [owner], posted: POSTED('id') });
    expect(await give(3, newId())).toEqual({ draft: 'done', posted: POSTED('id') });
  });
});

describe('a wrong version, besides', () => {
  it.each(KINDS)(
    'stale version: a reversed document answers as a posted one, its %s',
    async (kind) => {
      const { id } = await record(kind, 'reversed');
      const first = text(kind, 0);
      const type = typeOf(kind);
      for (const [, policy] of WRITERS) {
        const save = (expectedVersion: number) =>
          refused(policy(), type, id, (store) =>
            store.update(type.id, id, { expectedVersion, values: { [first]: 'Other' } }),
          );
        expect(await save(0)).toEqual([VERSION]);
        expect(await save(9)).toEqual(STALE);
        expect(await save(1)).toEqual({ conflict: [first] });
        expect(await save(2)).toEqual(POSTED(first));
        expect(await save(3)).toEqual(POSTED(first));
        const drop = (expectedVersion: number) =>
          refused(policy(), type, id, (store) => store.remove(type.id, id, { expectedVersion }));
        expect(await drop(9)).toEqual(STALE);
        expect(await drop(3)).toEqual(POSTED('id'));
      }
    },
  );

  // One case for each way of the move: together they came over the time limit on a busy machine.
  it.each(
    WRITERS.flatMap(([who, policy]) =>
      (
        [
          ['draft', 'draft'],
          ['draft', 'posted'],
          ['posted', 'draft'],
          ['posted', 'posted'],
        ] as const
      ).map(([from, to]) => [from, to, who, policy] as const),
    ),
  )(
    'stale version: a line moved out of a document in %s into one in %s, for a writer %s',
    async (from, to, _who, policy) => {
      const at = fieldOf(w.line, 'invoice').id;
      /** The line of a document in state `from`, sent to one in state `to`. */
      const move = async (from: State, to: State, expectedVersion: number, more: Sent = {}) => {
        const [line, target] = [await record('line', from), await record('line', to)];
        const values = { [at]: target.invoice, ...more } as never;
        return refused(policy(), w.line, line.id, async (store) => {
          const dry = await told(
            store,
            w.line,
            line.id,
            checkWrite(depsOf(policy()), {
              action: 'update',
              typeId: w.line.id,
              id: line.id,
              values,
              expectedVersion,
            }),
          );
          // The dry run leaves the state to the write, and nothing else.
          const own = expectedVersion === 3 && (from !== 'draft' || to !== 'draft');
          expect(dry).toEqual(own ? POSTED(at) : more[text('line', 0)] === 5 ? [broken] : 'done');
          return store.update(w.line.id, line.id, { expectedVersion, values });
        });
      };
      const broken = { path: text('line', 0), code: 'invalid_type' };
      const fixed = from === 'posted' || to === 'posted';
      expect(await move(from, to, 0)).toEqual([VERSION]);
      expect(await move(from, to, 9)).toEqual(STALE);
      expect(await move(from, to, 9, { [text('line', 0)]: 5 })).toEqual([broken]);
      expect(await move(from, to, 1, { [text('line', 0)]: 'Other' })).toEqual({
        conflict: [text('line', 0)],
      });
      for (const version of [2, 3]) {
        expect(await move(from, to, version)).toEqual(fixed ? POSTED(at) : 'done');
      }
    },
  );

  it(
    'any version: a line whose document its writer cannot read says document_parent, whatever else',
    async () => {
      const at = fieldOf(w.line, 'invoice').id;
      const parent = [{ path: at, code: 'document_parent' }];
      const none = person({ read: { allow: false } });
      for (const state of STATES) {
        const { id } = await record('line', state);
        for (const expectedVersion of [0, 1, 2, 3, 9]) {
          const values = { [text('line', 0)]: 5 } as never;
          const typeId = w.line.id;
          for (const run of [
            (store: RecordStore) => store.update(typeId, id, { expectedVersion, values }),
            (store: RecordStore) => store.remove(typeId, id, { expectedVersion }),
            () =>
              checkWrite(depsOf(none), { action: 'update', typeId, id, values, expectedVersion }),
            () => setRecordOwner(depsOf(none), typeId, id, { expectedVersion, ownerId: 'x' }),
          ]) {
            expect(await refused(none, w.line, id, run), `${state} ${expectedVersion}`).toEqual(
              parent,
            );
          }
        }
      }
      // Moved into a document the writer cannot read, by a wrong version too.
      const { id } = await record('line', 'draft');
      const own = { op: 'eq', left: { field: 'id' }, right: { value: '' } };
      for (const state of STATES) {
        const target = await record('document', state);
        const line = await w.store.get(w.line.id, id);
        const when = { v: 1, root: { ...own, right: { value: line?.values[at] } } } as never;
        const policy = person({ read: { allow: true, when } });
        for (const expectedVersion of [0, 1, 3, 9]) {
          expect(
            await refused(policy, w.line, id, (store) =>
              store.update(w.line.id, id, { expectedVersion, values: { [at]: target.invoice } }),
            ),
          ).toEqual(parent);
        }
      }
    },
    CASE_MS,
  );

  it('a new line has no version: a posted document says so', async () => {
    const lineOf = (invoice: string) =>
      byId(w.line, {
        invoice,
        description: 'Work',
        quantity: 1,
        unit_price: { amount: 100, currency: 'EUR' },
      });
    for (const [, policy] of WRITERS) {
      const { invoice } = await record('document', 'posted');
      const store = createRecordStore(depsOf(policy()));
      expect(
        await refused(policy(), w.invoice, invoice, () =>
          store.create(w.line.id, { values: lineOf(invoice) }),
        ),
      ).toEqual(POSTED(fieldOf(w.line, 'invoice').id));
    }
  });

  it('a conflict on a posted document shows no hidden field', async () => {
    const { id } = await record('document', 'posted');
    const hidden = ['status', 'number', 'posted_at'].map((key) => fieldOf(w.invoice, key).id);
    const store = createRecordStore(depsOf(person({ hidden })));
    const error = await store
      .update(w.invoice.id, id, { expectedVersion: 9, values: { [text('document', 0)]: 'x' } })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    const shown = Object.keys((error as ConflictError).current.values);
    expect(shown.filter((field) => hidden.includes(field))).toEqual([]);
  });
});
