// Isolation inputs of the intake's procedures (TIMPS1S04; docs/design/part-40-core.md sections 4.3
// and 6): every procedure that takes an id swaps in B's, the project's and the run's each on its
// own, which must answer NOT_FOUND and change nothing. The world gives each tenant an open
// project of its owner with a finished run (`seedIntake`); before each call the project is put back
// as it was seeded, since the valid `remove` leaves it `removing`. The attack cases inside one
// workspace (`isolation/intake-cases`) call these entries too, as the owner and as colleagues.
import { newId } from '@erp/db/id';
import { createTestEgress, startTestServer } from '@erp/egress/testing';
import { onTestFinished } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { PIPEDRIVE_TOKEN, pipedriveFake } from '../intake/sources/fakes/pipedrive.ts';
import { asTableOwner, seedIntake } from '../isolation/world.ts';
import type { IdKind, PrepareCall, ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

/** A's project as the world seeded it. */
const asSeeded = async (_call: PrepareCall, t: TenantIds): Promise<void> => {
  await seedIntake(t, t);
};

/** As seeded, but the file of A was sent and not completed yet: its bytes are in the store. */
const sent = async (call: PrepareCall, t: TenantIds): Promise<void> => {
  await asSeeded(call, t);
  for (const [table, id] of [
    ['intake_sources set state', t.intakeSourceId],
    ['file_objects set status', t.intakeFileId],
  ]) {
    await asTableOwner(t.tenantId, `update tenant.${table} = 'uploading' where id = $1::uuid`, [
      id,
    ]);
  }
};

/** The Pipedrive connection made for a workspace, by its ordinary one (B's stays the ordinary one). */
const pipedriveOf = new Map<string, string>();
/** As seeded, but the project reads a Pipedrive connection, whose vendor answers during the test. */
const connected = async (call: PrepareCall, t: TenantIds): Promise<void> => {
  await asSeeded(call, t);
  const vendor = pipedriveFake.world();
  const server = await startTestServer((req) => vendor.answer(req, new Set([PIPEDRIVE_TOKEN])));
  onTestFinished(async () => {
    setEgressForTests(null);
    await server.close();
  });
  const [host = ''] = pipedriveFake.hosts;
  const near = ['127.0.0.1'];
  const connect = { [host]: { address: '127.0.0.1', port: server.port } };
  setEgressForTests(createTestEgress({ resolve: { [host]: near }, allowAddresses: near, connect }));
  // Made once: the second time it is refused as taken.
  const id = pipedriveOf.get(t.connectionId) ?? newId();
  const own = { key: 'x_import', name: 'Import', connector: 'pipedrive', settings: {} };
  await call('connections.create', { id, ...own, secrets: { token: PIPEDRIVE_TOKEN } });
  pipedriveOf.set(t.connectionId, id);
  // With the account the vendor names: the seeded project has a staged row and a link.
  const { account } = pipedriveFake;
  const config = { source: 'pipedrive', params: {}, objects: ['persons'], account };
  await asTableOwner(
    t.tenantId,
    `update tenant.intake_projects set source_kind = 'connector', connection_id = $2::uuid,
        source_config = $3::jsonb where id = $1::uuid`,
    [t.intakeProjectId, id, JSON.stringify(config)],
  );
};

const PROJECT = { intakeProjectId: 'intakeProjectId' } as const;
const RUN = { ...PROJECT, intakeRunId: 'intakeRunId' } as const;

const entry = (
  input: (t: TenantIds) => Record<string, unknown>,
  swap: Partial<Record<IdKind, IdKind>>,
): ProcedureEntry => ({ input, swap, prepare: asSeeded });

const SOURCE = { ...PROJECT, intakeSourceId: 'intakeSourceId' } as const;
const byProject = (t: TenantIds) => ({ projectId: t.intakeProjectId });
const byChoice = (t: TenantIds) => ({ ...byProject(t), objects: ['persons', 'deals'] });
const bySource = (t: TenantIds) => ({ projectId: t.intakeProjectId, sourceId: t.intakeSourceId });
const byRun = (t: TenantIds) => ({ projectId: t.intakeProjectId, runId: t.intakeRunId });

export const procedures: ProcedureInputs = {
  'intake.projects.create': {
    input: (t) => ({ name: `${t.subdomain} added ${newId().slice(-6)}` }),
    swap: {},
  },
  'intake.projects.list': { input: () => ({}), swap: {} },
  'intake.projects.get': entry((t) => ({ projectId: t.intakeProjectId }), PROJECT),
  'intake.projects.update': entry(
    (t) => ({
      projectId: t.intakeProjectId,
      name: `${t.subdomain} renamed`,
      options: { defaultCountry: 'SE' },
    }),
    PROJECT,
  ),
  'intake.runs.get': entry(byRun, RUN),
  // The seeded run is finished: it is answered as it is.
  'intake.runs.cancel': entry(byRun, RUN),
  'intake.files.start': entry(
    (t) => ({ projectId: t.intakeProjectId, name: 'more.csv', size: 5, sha256: 'a'.repeat(64) }),
    PROJECT,
  ),
  'intake.files.complete': { ...entry(bySource, SOURCE), prepare: sent },
  'intake.files.remove': entry(bySource, SOURCE),
  // The seeded run is finished and the seeded file is uploaded: a new run starts.
  'intake.collect.start': entry((t) => ({ projectId: t.intakeProjectId }), PROJECT),
  // The seeded table is `ready`.
  'intake.tables.get': entry(
    (t) => ({ projectId: t.intakeProjectId, object: t.intakeObjectKey, rows: 5 }),
    PROJECT,
  ),
  'intake.plan.get': entry((t) => ({ projectId: t.intakeProjectId }), PROJECT),
  // The seeded project has no plan and no active run, and its table is `ready`: a new run starts. The
  // form with `goOn` needs a proposed plan; whose project it takes is in `intake/propose.test.ts`.
  'intake.plan.propose': entry(
    (t) => ({ projectId: t.intakeProjectId, expectedVersion: 0 }),
    PROJECT,
  ),
  // The seeded project has no plan; the seeded table has the column `Name`.
  'intake.plan.save': entry(
    (t) => ({
      projectId: t.intakeProjectId,
      expectedVersion: 0,
      checked: [{ table: t.intakeObjectKey, column: 'Name' }],
      plan: {
        version: 1,
        objects: [
          {
            source: t.intakeObjectKey,
            target: { typeKey: 'x_item' },
            match: { by: 'link' },
            fields: [
              {
                to: { fieldKey: 'x_name' },
                from: { column: 'Name' },
                transform: { kind: 'text' },
                onError: 'skip_value',
              },
            ],
          },
        ],
      },
    }),
    PROJECT,
  ),
  'intake.sources.list': { input: () => undefined, swap: {}, prepare: connected },
  'intake.sources.create': {
    input: (t) => ({
      name: `${t.subdomain} connected`,
      source: 'pipedrive',
      connectionId: pipedriveOf.get(t.connectionId) ?? t.connectionId,
    }),
    swap: { connectionId: 'connectionId' },
    prepare: connected,
  },
  'intake.sources.objects': { ...entry(byProject, PROJECT), prepare: connected },
  'intake.sources.choose': { ...entry(byChoice, PROJECT), prepare: connected },
  'intake.sources.get': { ...entry(byProject, PROJECT), prepare: connected },
  // Last: it leaves the project on its way out.
  'intake.projects.remove': entry((t) => ({ projectId: t.intakeProjectId }), PROJECT),
};
