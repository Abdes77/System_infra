// K1, the intake (part 40): the attack cases of docs/design/part-40-core.md section 6, written
// before the code they test (TIMPS1S03; autobuild/SPEC.md Q40.112). They stand in `intake-cases/`,
// a file for each part of the import, and every one is titled `TIMPS1 case <n>: …` with the number
// of section 6:
//
//   every-procedure.ts   1 and 16 over every `intake.*` procedure of the contract
//   projects.ts          1 at projects and runs
//   uploads.ts           1 at the files of a project; 10, a source file is no attachment
//   collect.ts           1 at the start of a collect and at the event of its job
//   mark.ts              8 and 9, which writes start a workflow
//   settle.ts            8 at the end of a run: which rows of the ledger count as written
//   staging.ts           11, what is never read into staging; 1 at a staged table
//   plan.ts              3, a plan that names something hidden
//   answers.ts           15, who has an account here
//   undo-mark.ts         8 after an undo: which of the writes with its command id is quiet
//   undo.ts              1, 5, 12 and 13 at the undo of a load
//
// The last two are titled `TIMPS2 …` (docs/design/part-40-core.md 5.6; autobuild/SPEC.md Q40.167).
// They were written before their code too: a file named in `WAITING` runs with `INTAKE_CASES=all` only,
// until the step that builds what it asks takes its name out, as it did for `undo-mark.ts`.
//
// Every test makes the owner's own valid call (or the import's own quiet write) first, since a
// procedure that does not work refuses a colleague just as well.
import './faults.ts';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type * as ObjectStoreModule from '../../src/adapters/object-store.ts';
import type * as ScanModule from '../../src/adapters/scan.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { useLocalStore } from '../files/support.ts';
import { cases as answers } from './intake-cases/answers.ts';
import { cases as collect } from './intake-cases/collect.ts';
import { cases as everyProcedure } from './intake-cases/every-procedure.ts';
import { cases as mark } from './intake-cases/mark.ts';
import { cases as plan } from './intake-cases/plan.ts';
import { cases as projects } from './intake-cases/projects.ts';
import { cases as settle } from './intake-cases/settle.ts';
import { cases as staging } from './intake-cases/staging.ts';
import {
  addProject,
  type Cases,
  type IntakeWorld,
  resetIntake,
  rowsOf,
  sqlOf,
  storeOf,
} from './intake-cases/support.ts';
import { cases as undo } from './intake-cases/undo.ts';
import { cases as undoMark } from './intake-cases/undo-mark.ts';
import { cases as uploads } from './intake-cases/uploads.ts';
import { changed, createWorld, intakeCsv, leaksOf, PLAN, seedIntake } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);
/** The files asked of the object store, `<tenant>/<file>`: `collect.ts` asks that none is read. */
const storeAsked = vi.hoisted((): string[] => []);
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ObjectStoreModule>();
  const noted =
    <I extends ObjectStoreModule.ObjectRef, O>(read: (ref: I) => Promise<O>) =>
    (ref: I): Promise<O> => {
      storeAsked.push(`${ref.tenantId}/${ref.fileId}`);
      return read(ref);
    };
  return {
    ...real,
    objectStore: () => {
      const store = real.objectStore();
      return (
        store && {
          ...store,
          stat: noted(store.stat),
          read: noted(store.read),
          readRange: noted(store.readRange),
        }
      );
    },
  };
});
/** The scanner itself, as a mock: `staging.ts` lets it give no verdict on a file. */
vi.mock('../../src/adapters/scan.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ScanModule>();
  return { ...real, scanFile: vi.fn(real.scanFile) };
});

/** Every file of cases, by name. */
const CASES: Record<string, Cases> = {
  'every-procedure': everyProcedure,
  projects,
  uploads,
  collect,
  mark,
  settle,
  staging,
  plan,
  answers,
  'undo-mark': undoMark,
  undo,
};
/** The files whose code is not built yet; nothing else may be left out. */
const WAITING: readonly string[] = ['undo'];
const MOUNTED = Object.entries(CASES).filter(
  ([name]) => process.env.INTAKE_CASES === 'all' || !WAITING.includes(name),
);

let world: IntakeWorld;
const at = () => world;

beforeAll(async () => {
  useLocalStore();
  const app = testApp();
  const w = await createWorld(app);
  const { ids, db, memberEmail, spareEmail } = w.a;
  // The member keeps the workspace's admin role, as the owner; the spare one gets a role
  // that grants nothing.
  const actor = { userId: null, staffId: null, requestId: 'k1-intake' };
  await setUserRoles(db, actor, ids.spareId, [ids.roleId]);
  const subdomain = `k1c${newId().replaceAll('-', '').slice(-10)}`;
  const email = `owner.${subdomain}@example.test`;
  const third = await seedTenant({ subdomain, plan: PLAN, users: [email] });
  const home = {
    tenantId: third.tenantId,
    subdomain,
    ownerId: third.users[email] as string,
    sharedTypeId: ids.sharedTypeId,
    recordId: newId(),
  };
  world = {
    app,
    w,
    owner: w.a.owner,
    admin: await signInAs(memberEmail, ids.host),
    plain: await signInAs(spareEmail, ids.host),
    seeded: {
      intakeProjectId: ids.intakeProjectId,
      intakeRunId: ids.intakeRunId,
      intakeSourceId: ids.intakeSourceId,
      intakeFileId: ids.intakeFileId,
      intakeObjectKey: ids.intakeObjectKey,
    },
    c: { ...home, ...(await seedIntake(home)) },
    storeAsked,
  };
}, 240_000);

describe("the world's intake rows", () => {
  it('stand in every workspace: a project of the owner with a row in each of the nine tables, all of them its own', async () => {
    const { w, c } = world;
    for (const t of [w.a.ids, w.b.ids, c]) {
      const project = { project_id: t.intakeProjectId };
      const [row] = await sqlOf(
        t.tenantId,
        `select p.name, p.owner_user_id::text as owner, p.state, r.kind, r.state as run,
                r.finished_at is not null as finished, s.state as source, o.object_key, o.state as object,
                x.cells, k.key_hash, i.items, l.record_id::text as linked, h.record_id::text as handed
           from tenant.intake_projects p
           join tenant.intake_runs r on r.project_id = p.id
           join tenant.intake_sources s on s.project_id = p.id
           join tenant.intake_objects o on o.project_id = p.id and o.source_id = s.id
           join tenant.intake_rows x on x.project_id = p.id and x.object_no = o.object_no
           join tenant.intake_keys k on k.project_id = p.id and k.row_no = x.row_no
           join tenant.intake_source_info i on i.project_id = p.id
           join tenant.intake_links l on l.project_id = p.id and l.source_object = o.object_key
           join tenant.intake_writes h on h.run_id = r.id and h.source_key = l.source_key
          where p.id = $1::uuid and r.id = $2::uuid and s.id = $3::uuid`,
        [project.project_id, t.intakeRunId, t.intakeSourceId],
      );
      const person = `${t.subdomain} person`;
      expect(row).toEqual({
        name: `${t.subdomain} project`,
        owner: t.ownerId,
        state: 'open',
        kind: 'collect',
        run: 'done',
        finished: true,
        source: 'uploaded',
        object_key: t.intakeObjectKey,
        object: 'ready',
        cells: ['1', person],
        key_hash: createHash('sha256').update(person).digest('hex'),
        items: [{ name: person }],
        linked: t.recordId,
        handed: t.recordId,
      });
      expect(t.intakeObjectKey).toContain(t.subdomain);
    }
  });

  it('have a real file: kind intake_source, of the owner, its size and hash those of the bytes in the store', async () => {
    const { w, c } = world;
    for (const t of [w.a.ids, w.b.ids, c]) {
      const [file] = await sqlOf(
        t.tenantId,
        `select f.kind, f.size::int as size, f.sha256, f.status, f.uploaded_by::text as owner
           from tenant.file_objects f join tenant.intake_sources s on s.file_id = f.id
          where s.id = $1::uuid and f.id = $2::uuid`,
        [t.intakeSourceId, t.intakeFileId],
      );
      const bytes = await storeOf().read({ tenantId: t.tenantId, fileId: t.intakeFileId });
      expect(bytes).toEqual(intakeCsv(t.subdomain));
      expect(new TextDecoder().decode(bytes ?? undefined)).toContain(t.subdomain);
      expect(file).toEqual({
        kind: 'intake_source',
        size: bytes?.byteLength,
        sha256: createHash('sha256')
          .update(bytes ?? '')
          .digest('hex'),
        status: 'scanning',
        owner: t.ownerId,
      });
    }
  });

  it("are B's own: an answer that holds one of its ids is a leak", () => {
    const { b } = world.w;
    for (const id of [
      b.ids.intakeProjectId,
      b.ids.intakeRunId,
      b.ids.intakeSourceId,
      b.ids.intakeFileId,
    ]) {
      expect(leaksOf({ id }, b)).toEqual([`B's id ${id}`]);
    }
    expect(leaksOf({ object: b.ids.intakeObjectKey }, b)).not.toEqual([]);
  });

  it('come back as they were after a call changed them (`seedIntake` with their ids)', async () => {
    const { ids } = world.w.a;
    // What the seeding makes anew: the times and the command id of the ledger row.
    const state = async () => {
      const rows: unknown[] = [];
      for (const table of ['projects', 'runs', 'sources', 'objects', 'rows', 'keys', 'links']) {
        rows.push(
          await sqlOf(
            ids.tenantId,
            `select to_jsonb(x) - '{created_at,touched_at,started_at,finished_at}'::text[] as row
               from tenant.intake_${table} x where tenant_id = $1::uuid`,
            [ids.tenantId],
          ),
        );
      }
      rows.push(
        await sqlOf(
          ids.tenantId,
          'select count(*)::int as n from tenant.intake_writes where tenant_id = $1::uuid',
          [ids.tenantId],
        ),
      );
      return rows;
    };
    const was = await state();
    for (const change of [
      `update tenant.intake_projects set state = 'closed', name = 'x'`,
      'delete from tenant.intake_sources',
      `update tenant.intake_rows set cells = '[]'`,
    ]) {
      await sqlOf(ids.tenantId, `${change} where tenant_id = $1::uuid`, [ids.tenantId]);
    }
    await storeOf().remove({ tenantId: ids.tenantId, fileId: ids.intakeFileId });
    await seedIntake(ids, world.seeded);
    expect(await state()).toEqual(was);
    expect(
      await storeOf().stat({ tenantId: ids.tenantId, fileId: ids.intakeFileId }),
    ).not.toBeNull();
    // The project a case adds, and what it takes away again.
    const added = await addProject(ids, ids.memberId, { run: 'queued' });
    const before = await rowsOf(world.w.a);
    await sqlOf(ids.tenantId, 'delete from tenant.intake_projects where id = $1::uuid', [
      added.projectId,
    ]);
    expect(changed(before, await rowsOf(world.w.a))).toEqual(['tenant.intake_projects']);
    await resetIntake(world);
    expect(await state()).toEqual(was);
  });
});

it('runs every file of `intake-cases/` but those that are named as waiting', () => {
  const files = readdirSync(new URL('./intake-cases/', import.meta.url))
    .map((file) => file.replace(/\.ts$/, ''))
    .filter((name) => name !== 'support');
  const mounted = MOUNTED.map(([name]) => name);
  expect([...new Set([...mounted, ...WAITING])].sort()).toEqual(files.sort());
  // One that waits is imported all the same, so the switch finds it.
  expect(Object.keys(CASES).sort()).toEqual(files.sort());
});

for (const [name, cases] of MOUNTED) {
  describe(`attack cases: ${name}`, () => cases(at));
}
