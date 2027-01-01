// What a run says after rights were taken away (TIMPSS09; found in the review of TIMPSS05): the four
// procedures that answer runs decide with the rights of now which fields and sums they name, for a
// preview and for a load whose sums were read back from records.
import type { JsonObject } from '@erp/db';
import { closeConnections, grantTenantFeature } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunCounts, RunView } from '../../src/intake/store.ts';
import { testApp } from '../../src/testing.ts';
import {
  ALL,
  type Desk,
  openDesk,
  type Project,
  planned,
  useJobs,
} from '../isolation/intake-cases/preview.ts';
import { okOf } from '../isolation/intake-cases/support.ts';
import { addRun } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});
useJobs();

/** What the records hold; stands nowhere but in `written`. */
const WRITTEN = 987_654_321;
const SOURCE = 1250;

let d: Desk;
let project: Project;
/** A real preview, and a load as its last commit leaves it. */
let runs: { preview: string; load: string };
const sql = <T>(text: string, params: unknown[] = []) => d.sql<T>(text, [d.tenantId, ...params]);
const planOf = async () =>
  (
    await sql<{ plan: JsonObject }>(
      'select plan from tenant.intake_projects where tenant_id = $1::uuid and id = $2::uuid',
      [project.projectId],
    )
  )[0]?.plan as JsonObject;

beforeAll(async () => {
  const app = testApp();
  d = await openDesk(() => ({ app }));
  for (const feature of ['intake.core', 'records.csv']) {
    await grantTenantFeature(d.tenantId, feature);
  }
  const kept = await d.create('me', 'person', { x_name: 'Stored', x_note: 'Stored note' });
  project = await d.project('me', {
    firms: [['1', 'A firm', '']],
    people: [
      ['1', 'Ann', 'told', '12.50', '', ''],
      ['2', 'Bo', '', '', '', ''],
    ],
  });
  await d.link(project, 'people', '2', 'person', kept);
  const preview = await d.previewed('me', project);
  const [found] = await sql<{ counts: RunCounts }>(
    'select counts from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid',
    [preview],
  );
  const counts = found?.counts as RunCounts;
  const load = await addRun(d, {
    ...{ projectId: project.projectId, kind: 'load', state: 'done' },
    plan: { plan: await planOf(), version: project.planVersion },
    counts: {
      ...counts,
      totals: counts.totals.map((total) => ({ ...total, written: WRITTEN })),
    } as unknown as JsonObject,
  });
  runs = { preview, load };
}, 120_000);
beforeEach(() => d.publish('me', {}));

type Which = keyof typeof runs;
/** The four procedures, each as the way to the view of a run. */
const PROCEDURES: Record<string, (runId: string) => Promise<RunView>> = {
  'runs.get': async (runId) =>
    okOf(await d.call('me', 'intake.runs.get', { projectId: project.projectId, runId }), 'get'),
  'runs.cancel': async (runId) =>
    okOf(
      await d.call('me', 'intake.runs.cancel', { projectId: project.projectId, runId }),
      'cancel',
    ),
  'projects.get': (runId) => ofProject('intake.projects.get', {}, runId),
  'projects.update': (runId) => ofProject('intake.projects.update', { name: 'Renamed' }, runId),
};
async function ofProject(path: string, input: object, runId: string): Promise<RunView> {
  const answer = await d.call('me', path, { projectId: project.projectId, ...input });
  const found = okOf<{ runs: RunView[] }>(answer, path).runs.find(({ id }) => id === runId);
  if (!found) throw new Error(`${path} does not name the run`);
  return found;
}

const TOTAL = { object: 'people', fieldKey: 'x_salary', currency: 'EUR', source: SOURCE };
const CLEARS = { x_note: 1 };
const writtenOf = (which: Which) => (which === 'load' ? WRITTEN : null);

describe.each(Object.entries(PROCEDURES))('intake.%s', (_, view) => {
  it.each(['preview', 'load'] as const)(
    'says all of a %s to a person who lost nothing',
    async (which) => {
      const { counts } = await view(runs[which]);
      expect(counts.totals).toEqual([{ ...TOTAL, written: writtenOf(which) }]);
      expect(counts.objects.people?.clears).toMatchObject(CLEARS);
      expect(counts.objects.people).toMatchObject({ rows: 2, create: 1, update: 1 });
    },
  );

  it.each(['preview', 'load'] as const)(
    'names no field of a %s that was hidden after it, and keeps the others',
    async (which) => {
      await d.publish('me', { person: { ...ALL, fields: { x_salary: 'hidden' } } });
      const money = await view(runs[which]);
      expect(money.counts.totals).toEqual([]);
      expect(money.counts.objects.people?.clears).toMatchObject(CLEARS);
      expect(money.counts.objects.people?.clears).not.toHaveProperty('x_salary');
      for (const gone of ['x_salary', String(SOURCE), String(WRITTEN)]) {
        expect(JSON.stringify(money), gone).not.toContain(gone);
      }

      await d.publish('me', { person: { ...ALL, fields: { x_note: 'hidden' } } });
      const note = await view(runs[which]);
      expect(JSON.stringify(note)).not.toContain('x_note');
      expect(note.counts.totals).toEqual([{ ...TOTAL, written: writtenOf(which) }]);
    },
  );

  it.each(['preview', 'load'] as const)(
    'names no field of a %s once its whole type was taken away',
    async (which) => {
      const no = { allow: false };
      await d.publish('me', { person: { read: no, create: no, update: no, delete: no } });
      const answer = await view(runs[which]);
      expect(answer.counts.totals).toEqual([]);
      expect(answer.counts.objects.people?.clears).toEqual({});
      expect(JSON.stringify(answer)).not.toMatch(/x_|1250|987654321/);
      // The numbers of rows are of the person's own file.
      expect(answer.counts.objects.people).toMatchObject({ rows: 2 });
    },
  );

  it('keeps the sum of the source, not that of the records, for who may only create', async () => {
    const no = { allow: false };
    await d.publish('me', { person: { ...ALL, read: no, update: no, delete: no } });
    expect((await view(runs.load)).counts.totals).toEqual([{ ...TOTAL, written: null }]);
  });
});

describe('a currency only the records hold', () => {
  it('is named only to a person who may read the sum', async () => {
    const [plan, [found]] = [
      await planOf(),
      await sql<{ counts: RunCounts }>(
        'select counts from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid',
        [runs.load],
      ),
    ];
    const stored = { ...TOTAL, currency: 'GBP', source: 0, written: WRITTEN };
    const totals = [{ ...TOTAL, written: WRITTEN }, stored];
    const load = await addRun(d, {
      ...{ projectId: project.projectId, kind: 'load', state: 'done' },
      plan: { plan, version: project.planVersion },
      counts: { ...found?.counts, totals } as unknown as JsonObject,
    });
    const no = { allow: false };
    for (const view of Object.values(PROCEDURES)) {
      await d.publish('me', {});
      expect((await view(load)).counts.totals).toEqual(totals);
      await d.publish('me', { person: { ...ALL, read: no, update: no, delete: no } });
      expect((await view(load)).counts.totals).toEqual([{ ...TOTAL, written: null }]);
    }
  });
});

describe('a run whose plan is gone', () => {
  it('names no field of a load without its copy, whatever the plan of the project is', async () => {
    const plan = await planOf();
    const setPlan = (value: JsonObject | null) =>
      sql(
        `update tenant.intake_runs set plan = $3::jsonb
          where tenant_id = $1::uuid and id = $2::uuid`,
        [runs.load, value && JSON.stringify(value)],
      );
    await setPlan(null);
    const { counts } = await (PROCEDURES['runs.get'] as (id: string) => Promise<RunView>)(
      runs.load,
    );
    await setPlan(plan);
    expect([counts.totals, counts.objects.people?.clears]).toEqual([[], {}]);
  });

  it('names no field of a preview after the plan changed; a load keeps its own', async () => {
    // By the new plan the same keys may be fields of another type.
    const { planVersion } = okOf<{ planVersion: number }>(
      await d.call('me', 'intake.plan.save', {
        projectId: project.projectId,
        expectedVersion: project.planVersion,
        plan: {
          version: 1,
          objects: [
            {
              ...{ source: 'people', target: { typeKey: 'x_person' }, sourceId: 'Id' },
              ...{ match: { by: 'link' }, fields: [planned('x_note', 'Note')] },
            },
          ],
        },
      }),
      'intake.plan.save',
    );
    expect(planVersion).toBeGreaterThan(project.planVersion);
    for (const view of Object.values(PROCEDURES)) {
      expect((await view(runs.preview)).counts.totals).toEqual([]);
      expect((await view(runs.preview)).counts.objects.people?.clears).toEqual({});
      expect((await view(runs.load)).counts.totals).toEqual([{ ...TOTAL, written: WRITTEN }]);
    }
  });
});
