// The import mark (step TIMPS1S09a; autobuild/SPEC.md Q40.110; docs/design/part-40-core.md C5 to C7)
// and `linkOf`. `mark.slow.test.ts` holds KIMP17 in full; here its three cases have ten records each.
// The attack cases 8 and 9, through the API, stand in ../isolation/intake-cases/mark.ts.
import { type Change, commitChange, type Json, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { type JobContext, jobByName } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { importMarkOf, isQuiet, type NoiseKind } from '../../src/intake/mark.ts';
import { linkOf } from '../../src/intake/store.ts';
import { WORKFLOWS_TRIGGER_JOB } from '../../src/jobs/workflows-trigger.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { COMPANY, DEAL, NAME, objectOf, ROLE_IDS } from '../procedures/support.ts';
import {
  addLoad,
  closeTriggerJob,
  createDeal,
  handled,
  importDeal,
  type LedgerRow,
  ledger,
  type MarkWorkspace,
  markWorkspace,
  startedBy,
  useTriggerJob,
} from './mark-support.ts';
import { sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

let ws: MarkWorkspace;
let other: MarkWorkspace;

beforeAll(async () => {
  ws = await markWorkspace();
  other = await markWorkspace();
  useTriggerJob();
}, 60_000);
afterAll(() => closeTriggerJob([ws.tenantId, other.tenantId]), 30_000);

type Update = Parameters<MarkWorkspace['store']['update']>[2];
const values = (name: string) => ({ [NAME]: name }) as Update['values'];
const setLedger = (commandId: string, state: string, version: number | null) =>
  sql(
    ws,
    `update tenant.intake_writes set state = $3, written_version = $4
      where tenant_id = $1::uuid and (command_id = $2::uuid or undo_command_id = $2::uuid)`,
    [commandId, state, version],
  );

const STATES = ['open', 'handed', 'written', 'refused', 'undone', 'kept'];

describe('KIMP17, ten records of each kind', () => {
  it('an import starts nothing, one that sets off workflows and a person start one each, undo as the import', async () => {
    const quiet: string[] = [];
    const loud: string[] = [];
    const byHand: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      quiet.push(await importDeal(ws, ws.quiet));
      byHand.push(await createDeal(ws, i % 2 === 0 ? {} : { commandId: newId() }));
      loud.push(await importDeal(ws, ws.loud));
    }
    // Undo of one record of each load: a change taken back, then a delete, each with its own id.
    for (const [ids, load] of [
      [quiet, ws.quiet],
      [loud, ws.loud],
    ] as const) {
      const id = ids[0] as string;
      const undo = async (expectedVersion: number, remove: boolean) => {
        const commandId = newId();
        await ledger(ws, [
          {
            run_id: load.runId,
            command_id: newId(),
            record_id: id,
            state: 'written',
            version: expectedVersion,
            undo_command_id: commandId,
          },
        ]);
        if (remove) await ws.store.remove(DEAL, id, { expectedVersion, commandId });
        else
          await ws.store.update(DEAL, id, { expectedVersion, commandId, values: values('before') });
      };
      await undo(1, false);
      await undo(2, true);
    }
    expect(await handled([ws.tenantId], 500)).toEqual({ events: 34, outcomes: ['done'] });
    const [none, asked, people] = await Promise.all(
      [quiet, loud, byHand].map((ids) => startedBy(ws, ids)),
    );
    process.stdout.write(
      `KIMP17 small: runs=${none?.length} setsOff=${asked?.length} byHand=${people?.length}\n`,
    );
    const first = (ids: string[]) => ids.map((id) => `${id}:1`);
    expect(none).toEqual([]);
    expect(asked).toEqual([...first(loud), `${loud[0]}:2`, `${loud[0]}:3`].sort());
    expect(people).toEqual(first(byHand).sort());
  }, 30_000);
});

describe('which row of the ledger counts', () => {
  let id: string;
  const commandId = newId();
  const undoId = newId();
  /** Version 1 as the import wrote it, 2 as undo did, 3 and 4 a person's, 4 with an id of their own. */
  const at = (version: number) => ({ typeId: DEAL, id, version });
  const mark = () => ({ ...ws.quiet, setsOff: new Set() });

  beforeAll(async () => {
    id = await createDeal(ws, { commandId });
    const change = (expectedVersion: number, command?: string) =>
      ws.store.update(DEAL, id, {
        expectedVersion,
        values: values(`v${expectedVersion}`),
        ...(command ? { commandId: command } : {}),
      });
    await change(1, undoId);
    await change(2);
    await change(3, newId());
  });
  const only = async (row: Partial<LedgerRow>) => {
    await sql(ws, 'delete from tenant.intake_writes where tenant_id = $1::uuid', []);
    await ledger(ws, [
      { run_id: ws.quiet.runId, command_id: commandId, record_id: id, written_version: 1, ...row },
    ]);
  };

  it('command_id: every state but open and refused, with no version yet or that of the write', async () => {
    await only({});
    const counted: string[] = [];
    for (const state of STATES) {
      for (const version of [null, 1, 2]) {
        await setLedger(commandId, state, version);
        const found = await importMarkOf(ws.db, at(1));
        if (found) {
          expect(found).toEqual(mark());
          counted.push(`${state} ${version}`);
        }
      }
    }
    expect(counted).toEqual(
      ['handed', 'written', 'undone', 'kept'].flatMap((state) => [`${state} null`, `${state} 1`]),
    );
  });

  it('undo_command_id: the write of undo, whatever the state and the version of the import', async () => {
    await only({ command_id: newId(), undo_command_id: undoId });
    for (const state of STATES) {
      for (const version of [null, 1, 2]) {
        await setLedger(undoId, state, version);
        expect(await importMarkOf(ws.db, at(2)), `${state} ${version}`).toEqual(mark());
      }
    }
    // It is the mark of that write alone.
    for (const version of [1, 3, 4, 5]) expect(await importMarkOf(ws.db, at(version))).toBeNull();
  });

  it('a row of another record or another type marks nothing, by either id', async () => {
    for (const wrong of [{ record_id: newId() }, { type_id: COMPANY }]) {
      await only({ ...wrong, written_version: null });
      expect(await importMarkOf(ws.db, at(1))).toBeNull();
      await only({ ...wrong, command_id: newId(), undo_command_id: undoId });
      expect(await importMarkOf(ws.db, at(2))).toBeNull();
    }
  });

  it('a write with no command id, or one no ledger holds, has no mark; nor has a write that is not there', async () => {
    await only({});
    expect(await importMarkOf(ws.db, at(1))).toEqual(mark());
    for (const version of [3, 4, 5, 0, 1.5]) {
      expect(await importMarkOf(ws.db, at(version)), String(version)).toBeNull();
    }
    expect(await importMarkOf(ws.db, { ...at(1), id: 'x' })).toBeNull();
    expect(await importMarkOf(ws.db, { ...at(1), typeId: COMPANY })).toBeNull();
  });

  it("another workspace's ledger marks nothing, and reads nothing here", async () => {
    await sql(ws, 'delete from tenant.intake_writes where tenant_id = $1::uuid', []);
    await ledger(other, [{ run_id: other.quiet.runId, command_id: commandId, record_id: id }]);
    expect(await importMarkOf(ws.db, at(1))).toBeNull();
    expect(await importMarkOf(other.db, at(1))).toBeNull();
  });

  it('the four passes count alike, 3 and 4 without an import and without staging', async () => {
    for (const pass of [1, 2, 3, 4]) {
      const bare = pass > 2 ? { import_id: null, line: null, object_no: 0, row_no: 0 } : {};
      await only({ pass, ...bare });
      expect(await importMarkOf(ws.db, at(1)), `pass ${pass}`).toEqual(mark());
      await only({ pass, ...bare, command_id: newId(), undo_command_id: undoId });
      expect(await importMarkOf(ws.db, at(2)), `undo of pass ${pass}`).toEqual(mark());
    }
  });

  it('is quiet for every kind but those the run sets off; a write without a mark for none', async () => {
    const kinds: NoiseKind[] = ['workflows', 'notifications', 'webhooks', 'integrations', 'ai'];
    const quietFor = async (version: number) => {
      const quiet: NoiseKind[] = [];
      for (const kind of kinds) if (await isQuiet(ws.db, at(version), kind)) quiet.push(kind);
      return quiet;
    };
    await only({});
    expect(await quietFor(1)).toEqual(kinds);
    expect(await quietFor(3)).toEqual([]);
    const some = await addLoad(ws, ['webhooks', 'ai']);
    await only({ run_id: some.runId });
    expect(await quietFor(1)).toEqual(['workflows', 'notifications', 'integrations']);
    expect(await importMarkOf(ws.db, at(1))).toEqual({
      ...some,
      setsOff: new Set(['webhooks', 'ai']),
    });
    // The project's choice of now does not reach records of a run that has started.
    await sql(
      ws,
      `update tenant.intake_projects set options = '{"setsOff":["workflows"]}'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [some.projectId],
    );
    expect(await isQuiet(ws.db, at(1), 'workflows')).toBe(true);
  });
});

describe("only the undo's own write is quiet, not its id used again", () => {
  /** A colleague who may write every deal: the project is the administrator's. */
  let colleague: MarkWorkspace['store'];
  beforeAll(async () => {
    const { userId } = ws.mover;
    await setUserRoles(
      ws.db,
      { userId: null, staffId: null, requestId: 'import-mark-test' },
      userId,
      [ROLE_IDS.admin],
    );
    const ref = { kind: 'user', userId, roleId: null } as const;
    colleague = (await principalOf(ws.db, ref, 'import-mark-test')).store;
  });

  interface Undoing {
    id: string;
    undoId: string;
  }
  /** A record a load wrote as version 1, whose undo has its id in the ledger and has not written. */
  async function undoing(load = ws.quiet): Promise<Undoing> {
    const id = await importDeal(ws, load);
    const undoId = newId();
    const given = await sql(
      ws,
      `update tenant.intake_writes set state = 'written', written_version = 1, undo_command_id = $3::uuid
        where tenant_id = $1::uuid and record_id = $2::uuid returning 1`,
      [id, undoId],
    );
    expect(given).toHaveLength(1);
    return { id, undoId };
  }
  type Action = 'update' | 'remove';
  /** Writes the record from version `from` with the undo's id. */
  async function write(
    store: MarkWorkspace['store'],
    { id, undoId }: Undoing,
    from: number,
    action: Action = 'update',
  ): Promise<void> {
    const how = { expectedVersion: from, commandId: undoId };
    if (action === 'remove') await store.remove(DEAL, id, how);
    else await store.update(DEAL, id, { ...how, values: values(`from ${from}`) });
  }
  /** The command log forgets the id, as its sweep does after 14 days. */
  async function forget({ undoId }: Undoing): Promise<void> {
    const gone = await sql(
      ws,
      'delete from tenant.command_log where tenant_id = $1::uuid and command_id = $2::uuid returning 1',
      [undoId],
    );
    expect(gone).toHaveLength(1);
  }
  const quietAt = ({ id }: Undoing, version: number) =>
    isQuiet(ws.db, { typeId: DEAL, id, version }, 'workflows');

  it.each(['update', 'remove'] as const)(
    "the undo's own %s is quiet, before and after the command log forgot its id",
    async (action) => {
      const undone = await undoing();
      await write(ws.store, undone, 1, action);
      expect(await quietAt(undone, 2)).toBe(true);
      await forget(undone);
      expect(await quietAt(undone, 2)).toBe(true);
    },
  );

  it.each(['update', 'remove'] as const)(
    "a second write with the id, the owner's or a colleague's %s, is not",
    async (action) => {
      for (const store of [ws.store, colleague]) {
        const undone = await undoing();
        await write(ws.store, undone, 1);
        await forget(undone);
        await write(store, undone, 2, action);
        expect([await quietAt(undone, 2), await quietAt(undone, 3)]).toEqual([true, false]);
      }
    },
  );

  it.each(['update', 'remove'] as const)(
    "a colleague's first %s with the id is not quiet, whatever the state of the row",
    async (action) => {
      const early = await undoing();
      await write(colleague, early, 1, action);
      for (const state of STATES) {
        await setLedger(early.undoId, state, 1);
        expect(await quietAt(early, 2), state).toBe(false);
      }
    },
  );

  it("a colleague's write with the id does not take the quiet from the undo that comes after it", async () => {
    const early = await undoing();
    await write(colleague, early, 1);
    await forget(early);
    await write(ws.store, early, 2);
    expect([await quietAt(early, 2), await quietAt(early, 3)]).toEqual([false, true]);
  });

  it('what the load sets off is set off by its undo too, and nothing else', async () => {
    const some = await addLoad(ws, ['webhooks', 'ai']);
    const undone = await undoing(some);
    await write(ws.store, undone, 1);
    const at = { typeId: DEAL, id: undone.id, version: 2 };
    expect(await importMarkOf(ws.db, at)).toEqual({
      ...some,
      setsOff: new Set(['webhooks', 'ai']),
    });
    expect(await isQuiet(ws.db, at, 'webhooks')).toBe(false);
    expect(await isQuiet(ws.db, at, 'workflows')).toBe(true);
  });

  it("an id that stands as a load's own in one row and as an undo's in another is the load's", async () => {
    const early = await undoing(ws.loud);
    await ledger(ws, [{ run_id: ws.quiet.runId, command_id: early.undoId, record_id: early.id }]);
    await write(colleague, early, 1);
    expect(await quietAt(early, 2)).toBe(true);
  });

  it('the history is asked for an id of undo alone, after the ledger and once', async () => {
    const undone = await undoing();
    await write(ws.store, undone, 1);
    const asked = async (version: number) => {
      const { db, sent } = noting(ws.db);
      expect(await isQuiet(db, { typeId: DEAL, id: undone.id, version }, 'workflows')).toBe(true);
      return sent.map((s) => (s.text.includes('intake_') ? 'ledger' : 'history'));
    };
    expect(await asked(1)).toEqual(['history', 'ledger']);
    expect(await asked(2)).toEqual(['history', 'ledger', 'history']);
  });
});

interface Sent {
  text: string;
  params: readonly unknown[];
}
/** `db`, noting every statement it reads with. */
function noting(db: TenantDb): { db: TenantDb; sent: Sent[] } {
  const sent: Sent[] = [];
  return {
    sent,
    db: {
      tenantId: db.tenantId,
      read: (fn) =>
        db.read((tx) =>
          fn({
            tenantId: tx.tenantId,
            storage: tx.storage,
            query: (text, params = []) => {
              sent.push({ text, params });
              return tx.query(text, params);
            },
          }),
        ),
    },
  };
}
const ofLedger = (sent: Sent[]) => sent.filter((s) => s.text.includes('intake_'));

describe('what the mark costs', () => {
  /** Hands the trigger job one event, as the runner does; what it read of the ledger and committed. */
  async function trigger(topic: string, payload: Json) {
    const job = jobByName(WORKFLOWS_TRIGGER_JOB);
    if (!job) throw new Error('no trigger job');
    const { db, sent } = noting(ws.db);
    let commits = 0;
    const event = { id: newId(), topic, payload, createdAt: new Date() };
    const ctx: JobContext = {
      job: job.name,
      tenantId: ws.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db,
      actor: { userId: null, staffId: null, requestId: 'job:import-mark' },
      event,
      idempotencyKey: `${job.name}:${event.id}`,
      commit: <T>(change: Change<T>) => {
        commits += 1;
        return commitChange(ws.db, change);
      },
    };
    await job.handler(ctx);
    return { ledger: ofLedger(sent).length, commits };
  }

  it('without a matching workflow the ledger is not asked; with one, once', async () => {
    const company = newId();
    const commandId = newId();
    await ledger(ws, [
      { run_id: ws.quiet.runId, command_id: commandId, record_id: company, type_id: COMPANY },
    ]);
    const name = objectOf('field', 'name', COMPANY).id;
    await ws.store.create(COMPANY, {
      id: company,
      commandId,
      values: { [name]: 'Acme' } as Update['values'],
    });
    const payload = { typeId: COMPANY, id: company, version: 1 };
    expect(await trigger('record.created', payload)).toEqual({ ledger: 0, commits: 0 });
    const deal = (id: string) => ({ typeId: DEAL, id, version: 1 });
    const imported = await importDeal(ws, ws.quiet);
    // No commit of its own: the runner closes the event, as for one that matches nothing.
    expect(await trigger('record.created', deal(imported))).toEqual({ ledger: 1, commits: 0 });
    const asked = await importDeal(ws, ws.loud);
    expect(await trigger('record.created', deal(asked))).toEqual({ ledger: 1, commits: 1 });
    // Without a command id there is nothing to look for in the ledger.
    const byHand = await createDeal(ws);
    expect(await trigger('record.created', deal(byHand))).toEqual({ ledger: 0, commits: 1 });
  });

  it('a filled ledger is read by its two indexes, never whole', async () => {
    const id = await importDeal(ws, ws.quiet);
    await sql(
      ws,
      `insert into tenant.intake_writes
         (tenant_id, command_id, run_id, seq, object_no, row_no, type_id, record_id, source_object,
          source_key, undo_command_id)
       select $1::uuid, gen_random_uuid(), $2::uuid, n, 1, n, $3::uuid, $4::uuid, 'filling', 'i:' || n,
              case when n % 2 = 0 then gen_random_uuid() end
         from generate_series(1, 20000) n`,
      [ws.quiet.runId, DEAL, id],
    );
    await withConn('migrator', 'tenant', (c) => c.query('analyze tenant.intake_writes'));
    const { db, sent } = noting(ws.db);
    expect(await isQuiet(db, { typeId: DEAL, id, version: 1 }, 'workflows')).toBe(true);
    const [asked] = ofLedger(sent);
    if (!asked) throw new Error('the ledger was not asked');
    type Node = { [key: string]: unknown; Plans?: Node[] };
    const [explained] = await ws.db.read((tx) =>
      tx.query<{ 'QUERY PLAN': { Plan: Node }[] }>(`explain (format json) ${asked.text}`, [
        ...asked.params,
      ]),
    );
    const nodes: Node[] = [];
    const walk = (node: Node) => {
      nodes.push(node);
      for (const child of node.Plans ?? []) walk(child);
    };
    walk(explained?.['QUERY PLAN'][0]?.Plan as Node);
    const how = nodes.filter((n) => n['Relation Name'] === 'intake_writes');
    expect(how.map((n) => n['Node Type'])).not.toContain('Seq Scan');
    // The id itself is looked up in the index, not every row of the workspace.
    const looked = nodes
      .filter((n) => n['Index Name'] !== undefined && String(n['Index Name']).includes('writes'))
      .map((n) => [
        n['Index Name'],
        /\(((undo_)?command_id) = /.exec(String(n['Index Cond']))?.[1],
      ]);
    expect(looked.sort()).toEqual([
      ['intake_writes_pkey', 'command_id'],
      ['intake_writes_undo_idx', 'undo_command_id'],
    ]);
    await sql(
      ws,
      `delete from tenant.intake_writes where tenant_id = $1::uuid and source_object = 'filling'`,
      [],
    );
  }, 30_000);
});

describe('linkOf', () => {
  const link = (
    of: MarkWorkspace,
    row: { id: string; key: string; version: number; projectId?: string; changedAt?: string },
  ) =>
    sql(
      of,
      `insert into tenant.intake_links
         (tenant_id, project_id, source_object, source_key, type_id, record_id, record_version,
          source_changed_at, run_id)
       values ($1::uuid, $2::uuid, 'deals', $3, $4::uuid, $5::uuid, $6, $7::timestamptz, $8::uuid)`,
      [
        row.projectId ?? of.quiet.projectId,
        row.key,
        DEAL,
        row.id,
        row.version,
        row.changedAt ?? null,
        of.quiet.runId,
      ],
    );

  it('answers the row of the source a record came from, the one written last of several', async () => {
    const id = newId();
    await link(ws, { id, key: 'i:7', version: 3, changedAt: '2026-12-01T10:00:00Z' });
    const seven = {
      projectId: ws.quiet.projectId,
      sourceObject: 'deals',
      sourceKey: 'i:7',
      recordVersion: 3,
      sourceChangedAt: new Date('2026-12-01T10:00:00Z'),
      runId: ws.quiet.runId,
    };
    expect(await linkOf(ws.db, DEAL, id)).toEqual(seven);
    await link(ws, { id, key: 'i:1', version: 2 });
    expect(await linkOf(ws.db, DEAL, id)).toEqual(seven);
    await link(ws, { id, key: 'i:9', version: 5, projectId: ws.loud.projectId });
    expect(await linkOf(ws.db, DEAL, id)).toEqual({
      ...seven,
      projectId: ws.loud.projectId,
      sourceKey: 'i:9',
      recordVersion: 5,
      sourceChangedAt: null,
    });
  });

  it('null for a record of no import, of another type or another workspace, and for no id', async () => {
    const id = newId();
    await link(other, { id, key: 'i:1', version: 1 });
    expect(await linkOf(other.db, DEAL, id)).toMatchObject({ sourceKey: 'i:1' });
    expect(await linkOf(ws.db, DEAL, id)).toBeNull();
    expect(await linkOf(other.db, COMPANY, id)).toBeNull();
    expect(await linkOf(other.db, DEAL, newId())).toBeNull();
    expect(await linkOf(other.db, DEAL, 'x')).toBeNull();
    expect(await linkOf(other.db, 'x', id)).toBeNull();
  });
});
