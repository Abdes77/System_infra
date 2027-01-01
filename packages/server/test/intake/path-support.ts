// What a whole import needs that goes the way a person goes (`load-path.test.ts`, TIMPSS10b; the
// same way with undo behind it is `load-undo-path.test.ts`, TIMPSS11): the workspace, the people in it,
// the workbook, each step through the API and the real jobs, and the workspace's records and noise as
// the database holds them. The model alone is a stand-in.
//
//   const way = await openWay();                           in `beforeAll`, `await way.close()` after it
//   const { projectId } = await way.toLoaded(await way.newProject('Old system'), OLD_SYSTEM);
//   way.records() / way.fingerprint() / way.noise()        what stands in the workspace
import type { ConfigObject } from '@erp/config';
import { OUTBOX_SOURCE as OUTBOX } from '@erp/db';
import { newId } from '@erp/db/id';
import type { IntakePlan, PlanField } from '@erp/intake';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { recordTables } from '@erp/records';
import { expect, vi } from 'vitest';
import { askModel, setMockFixtures } from '../../src/adapters/model.ts';
import { intakeAiHooks } from '../../src/intake/ai-map.ts';
import type { NoiseKind, RunView } from '../../src/intake/store.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import type { TestSession } from '../../src/testing.ts';
import { useLocalStore } from '../files/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  COMPANY,
  crmWorkspace,
  DEAL,
  objectOf,
  ROLE_IDS,
  type Workspace,
} from '../procedures/support.ts';
import { startWebhookReceiver } from '../webhooks/receiver.ts';
import { addEndpoint, clearQueueOf } from '../webhooks/support.ts';
import { about, answer, book, call, item, okOf, type Reply, sql, upload } from './support.ts';

// ---------- the workbooks ----------

export type Sheets = Record<string, string[][]>;

/**
 * An export of an old system: three tables with references by name and by id, money in the
 * workspace's currency and in another one, a column that has no home (`Legacy code`), empty cells of a
 * field with a default (`Score`), three rows without what a record must have, a reference to nothing
 * (`Nowhere`), one to a row that is left out (deal 3) and a value that cannot be read (`no address`).
 */
export const OLD_SYSTEM: Sheets = {
  Companies: [
    ['Id', 'Name', 'Website', 'Phone', 'Email', 'Legacy code'],
    ['1', 'Acme', 'https://acme.example', '+46 8 123 456', 'info@acme.example', 'L-1'],
    ['2', 'Bolt', 'https://bolt.example', '', '', ''],
    ['3', '', 'https://noname.example', '', '', 'L-3'],
  ],
  People: [
    ['Id', 'First name', 'Last name', 'Email', 'Company', 'Score', 'Does'],
    ['1', 'Ada', 'Ek', 'ada@example.com', 'Acme', '40', 'Buyer'],
    ['2', 'Bo', 'Lund', 'bo@example.com', 'Bolt', '', 'Seller'],
    ['3', 'Cy', '', 'cy@example.com', 'Acme', '', 'Boss'],
    ['4', 'Di', 'Holm', 'di@example.com', 'Nowhere', '5', ''],
    ['5', 'Ed', 'Berg', 'no address', 'Bolt', '', ''],
  ],
  Deals: [
    ['Id', 'Name', 'Company', 'Contact', 'Stage', 'Amount', 'Currency'],
    ['1', 'Roof', 'Acme', '1', 'Lead', '1500.50', 'SEK'],
    ['2', 'Wall', 'Bolt', '2', 'Won', '2.75', 'EUR'],
    ['3', 'Gate', 'Bolt', '3', 'Lead', '10.00', 'SEK'],
    ['4', 'Yard', 'Acme', '4', '', '20.00', 'EUR'],
  ],
};

/**
 * The people alone, a month later: Bo does something else, Cy has a last name now, Fia is new, the
 * others are as they were. It takes the place of the table `People`.
 */
export const PEOPLE_LATER: Sheets = {
  People: [
    OLD_SYSTEM.People?.[0] as string[],
    OLD_SYSTEM.People?.[1] as string[],
    ['2', 'Bo', 'Lund', 'bo@example.com', 'Bolt', '', 'Manager'],
    ['3', 'Cy', 'Dahl', 'cy@example.com', 'Acme', '', 'Boss'],
    OLD_SYSTEM.People?.[4] as string[],
    OLD_SYSTEM.People?.[5] as string[],
    ['6', 'Fia', 'Gren', 'fia@example.com', 'Acme', '7', ''],
  ],
};

export const workbook = (sheets: Sheets): Uint8Array =>
  book(...Object.entries(sheets).map(([name, rows]): [string, ...string[][]] => [name, ...rows]));

// ---------- the workspace ----------

export const CONTACT = objectOf('record_type', 'contact').id;
/** The field of the workspace's own on a contact, and what a new contact gets there. */
export const SCORE = '0190f300-0000-7000-8000-00000040b001';
export const SCORE_DEFAULT = 10;
const TYPES = { company: COMPANY, contact: CONTACT, deal: DEAL } as const;
export type TypeKey = keyof typeof TYPES;

const scoreField = {
  id: SCORE,
  kind: 'field',
  key: 'x_score',
  rev: 1,
  body: {
    ...{ typeId: CONTACT, name: { en: 'Score' }, order: 900, type: 'number' },
    defaultValue: { formula: String(SCORE_DEFAULT) },
  },
} as ConfigObject;

/** A workflow of one step on every write of a type; `deleted` has to stand alone in a trigger. */
function workflowOn(type: TypeKey, on: ('created' | 'updated' | 'deleted')[]): ConfigObject {
  const step = newId();
  return {
    id: newId(),
    kind: 'workflow',
    key: `x_path_${type}_${on[0]}`,
    rev: 1,
    body: {
      name: { en: 'Every write' },
      enabled: true,
      trigger: { kind: 'record', typeId: TYPES[type], on },
      runAs: { kind: 'trigger' },
      start: step,
      steps: [{ id: step, type: 'condition', when: { formula: '1 = 1' } }],
    },
  } as ConfigObject;
}
const WORKFLOWS = (Object.keys(TYPES) as TypeKey[]).flatMap((type) => [
  workflowOn(type, ['created', 'updated']),
  workflowOn(type, ['deleted']),
]);

const FIELDS: Record<TypeKey, string[]> = {
  company: ['name', 'website', 'phone', 'email'],
  contact: ['first_name', 'last_name', 'email', 'company', 'job_title'],
  deal: ['name', 'company', 'contact', 'stage', 'amount'],
};
/** The keys of the fields of the three types, by their ids. */
const KEYS = new Map<string, string>([[SCORE, 'x_score']]);
for (const [type, keys] of Object.entries(FIELDS)) {
  for (const key of keys) KEYS.set(objectOf('field', key, TYPES[type as TypeKey]).id, key);
}

// ---------- what a person decides (KIMP7) ----------

/** One call that changes something, as the person made it. */
export interface Made {
  path: string;
  input: Record<string, unknown>;
}
/** The members of an input that only say which project, run or file is meant, and as of when. */
const WHICH = new Set(['projectId', 'runId', 'sourceId', 'expectedVersion', 'planVersion']);
/**
 * What counts as a decision (KIMP7): a call that carries a choice of the person, that is anything
 * beside ids and versions: which file, whether the model helps, what a column means. A start (`collect`,
 * `propose`, `preview`) and the end of an upload carry none, nor does reading. A choice made with
 * several members of one call is one decision, since it is one thing the person sends.
 */
export const decisionsOf = (made: readonly Made[]): string[] =>
  made
    .filter(({ input }) => Object.keys(input).some((member) => !WHICH.has(member)))
    .map(({ path }) => path);

// ---------- the way ----------

export type Counts = RunView['counts'];
export interface Preview {
  runId: string;
  counts: Counts;
  unusedColumns: { object: string; column: string; filled: number }[];
  unusedTables: { object: string; rows: number }[];
  // biome-ignore lint/suspicious/noExplicitAny: a test asserts what it reads of an answer
  [member: string]: any;
}
export interface StoredRecord {
  id: string;
  type: TypeKey;
  version: number;
  /** By the keys of the fields; a reference as the label of the record it leads to. */
  values: Record<string, unknown>;
}
export interface Noise {
  runs: string[];
  deliveries: string[];
  received: string[];
}
export interface Way {
  ws: Workspace;
  /** The person who imports: a salesperson. */
  me: TestSession;
  /** Every changing call of `me` since the last `newProject`. */
  made: Made[];
  as(path: string, input?: object): Promise<Reply>;
  /** As `as`; the answer must be 200. */
  // biome-ignore lint/suspicious/noExplicitAny: a test asserts what it reads of an answer
  ok(path: string, input?: object): Promise<any>;
  /** Every job until nothing is left to do, none of which failed. */
  jobs(): Promise<void>;
  /** Starts a run by `path`, runs the jobs, and answers the run as its owner sees it; it is `done`. */
  ran(path: string, input: object): Promise<RunView>;
  /** Makes a project; forgets the calls made before. */
  newProject(name: string): Promise<string>;
  /** Sends a workbook and has it read. */
  toStaged(projectId: string, name: string, sheets: Sheets): Promise<RunView>;
  /** From what is staged to a plan: the rules, one turn of the model, one correction by the person. */
  toPlan(projectId: string): Promise<{ plan: IntakePlan; planVersion: number }>;
  toPreview(projectId: string): Promise<Preview>;
  /** Starts the load of a preview and agrees to what it shows; the jobs do not run yet. */
  startLoad(projectId: string, preview: Preview): Promise<string>;
  /** The whole way from the workbook to the end of the load. */
  toLoaded(projectId: string, sheets: Sheets): Promise<{ preview: Preview; run: RunView }>;

  /** Every live record of the three types, by the label of the record. */
  records(): Promise<Record<string, StoredRecord>>;
  /**
   * The workspace's records: how many of each type, and all that stands in each live one, of every
   * type. Not their versions: undo puts the values back with a write of its own.
   */
  fingerprint(): Promise<{ types: Record<string, number>; records: Record<string, unknown> }>;
  /**
   * What the writes of records set off, as `<record> <version>`: the runs of the workflows, the
   * deliveries of the webhook, and the calls its receiver got (the record alone).
   */
  noise(): Promise<Noise>;
  close(): Promise<void>;
}

const FEATURES = [
  ...['intake.core', 'intake.ai', 'records.csv', 'notifications.inbox'],
  ...['workflows.core', 'webhooks.core'],
];

/** What the model says when it is asked: `Does` is the job title of a person. */
const theModel = () => {
  const said = answer(about('People', [item('Does', 'job_title')]));
  Object.assign(intakeAiHooks, {
    ready: () => true,
    ask: (input: Parameters<typeof askModel>[0]) => {
      setMockFixtures([{ match: '', steps: [said] }]);
      return askModel(input);
    },
  });
};

/** What the person puts right: the company of a person is meant by its name, the old code stays. */
function corrected(plan: IntakePlan): IntakePlan {
  const mine = structuredClone(plan);
  const of = (source: string) => {
    const found = mine.objects.find((object) => object.source === source);
    if (!found) throw new Error(`the plan has no ${source}`);
    return found;
  };
  const companies = of('Companies');
  const columnOf = ({ from }: PlanField) => ('column' in from ? from.column : null);
  companies.fields = companies.fields.filter((field) => columnOf(field) !== 'Legacy code');
  of('People').fields.push({
    to: { fieldKey: 'company' },
    from: { column: 'Company' },
    transform: { kind: 'reference', object: 'Companies', by: { column: 'Name' } },
    onError: 'skip_value',
  });
  return mine;
}

/**
 * A workspace on the CRM template with every job of the server, a published workflow and a webhook on
 * every write of a company, contact or deal, and a salesperson who imports. It takes the jobs, the
 * outgoing calls, the object store and the model of the process, and gives them back in `close`.
 */
export async function openWay(): Promise<Way> {
  useLocalStore();
  const model = { ...intakeAiHooks };
  const ws = await crmWorkspace('standard', [scoreField, ...WORKFLOWS]);
  await overrideFeatures(ws.tenantId, Object.fromEntries(FEATURES.map((key) => [key, true])));
  resetJobs();
  registerServerJobs();
  const receiver = await startWebhookReceiver();
  await addEndpoint(ws.db, {
    events: ['record.created', 'record.updated', 'record.deleted'],
    ...{ roleId: ROLE_IDS.admin, secrets: { current: receiver.secret } },
  });
  theModel();

  const me = ws.members.sales.session;
  const made: Made[] = [];
  const READS = /\.(get|list|skipped)$/;
  const way: Way = {
    ws,
    me,
    made,
    async as(path, input = {}) {
      if (!READS.test(path)) made.push({ path, input: { ...input } });
      return call(ws, me, `intake.${path}`, input);
    },
    ok: async (path, input) => okOf(await way.as(path, input)),
    async jobs() {
      const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });
      expect(ran.filter(({ outcome }) => outcome === 'failed')).toEqual([]);
    },
    async ran(path, input) {
      const { runId } = await way.ok(path, input);
      await way.jobs();
      const { projectId } = input as { projectId: string };
      const run = await way.ok('runs.get', { projectId, runId });
      expect(run, path).toMatchObject({ state: 'done', errorCode: null });
      return run;
    },
    async newProject(name) {
      const { projectId } = await way.ok('projects.create', { name });
      made.length = 0;
      return projectId;
    },
    async toStaged(projectId, name, sheets) {
      made.push({ path: 'files.start', input: { projectId, name } });
      const { sourceId, completed } = await upload(ws, me, projectId, name, workbook(sheets));
      made.push({ path: 'files.complete', input: { projectId, sourceId } });
      expect(okOf(completed)).toEqual({ state: 'uploaded' });
      return way.ran('collect.start', { projectId });
    },
    async toPlan(projectId) {
      const { planVersion: before } = await way.ok('plan.get', { projectId });
      await way.ran('plan.propose', { projectId, expectedVersion: before });
      const { planVersion: proposed } = await way.ok('plan.get', { projectId });
      const turn = await way.ok('plan.propose', {
        ...{ projectId, expectedVersion: proposed, goOn: true, useAi: true },
      });
      const plan = corrected(turn.plan);
      const { planVersion } = await way.ok('plan.save', {
        ...{ projectId, expectedVersion: turn.planVersion, plan },
      });
      return { plan, planVersion };
    },
    async toPreview(projectId) {
      const { planVersion } = await way.ok('plan.get', { projectId });
      await way.ran('preview.start', { projectId, planVersion });
      return way.ok('preview.get', { projectId });
    },
    async startLoad(projectId, { runId: previewRunId, counts, unusedColumns, unusedTables }) {
      const updates = Object.entries(counts.objects).flatMap(([object, { update }]) =>
        update > 0 ? [object] : [],
      );
      const confirm = {
        ...{ updates, leaveOut: false },
        unusedColumns: unusedColumns.map(({ object, column }) => ({ object, column })),
        unusedTables: unusedTables.map(({ object }) => object),
      };
      const { runId } = await way.ok('load.start', { projectId, previewRunId, confirm });
      return runId;
    },
    async toLoaded(projectId, sheets) {
      await way.toStaged(projectId, 'old system.xlsx', sheets);
      await way.toPlan(projectId);
      const preview = await way.toPreview(projectId);
      const runId = await way.startLoad(projectId, preview);
      await way.jobs();
      return { preview, run: await way.ok('report.get', { projectId, runId }) };
    },

    async records() {
      const rows = await liveRecords(ws, Object.values(TYPES));
      const keyOfType = new Map(Object.entries(TYPES).map(([key, id]) => [id, key as TypeKey]));
      const named = rows.map(({ id, typeId, version, data }) => {
        const values = Object.fromEntries(
          Object.entries(data).flatMap(([field, value]) =>
            value === null ? [] : [[KEYS.get(field) ?? field, value]],
          ),
        );
        const label = values.name ?? `${values.first_name} ${values.last_name}`;
        return { id, type: keyOfType.get(typeId) as TypeKey, version, values, label };
      });
      const labels = new Map(named.map(({ id, label }) => [id, String(label)]));
      // Two records of one label would be one in the answer: a row written twice.
      expect(new Set(labels.values()).size, 'a record twice').toBe(rows.length);
      return Object.fromEntries(
        named.map(({ label, values, ...record }) => [
          String(label),
          {
            ...record,
            values: Object.fromEntries(
              Object.entries(values).map(([key, value]) => [
                key,
                key === 'company' || key === 'contact'
                  ? (labels.get(String(value)) ?? `gone ${value}`)
                  : value,
              ]),
            ),
          },
        ]),
      );
    },
    async fingerprint() {
      const rows = await liveRecords(ws);
      const types: Record<string, number> = {};
      for (const { typeId } of rows) types[typeId] = (types[typeId] ?? 0) + 1;
      return {
        types,
        records: Object.fromEntries(rows.map(({ id, typeId, data }) => [id, { typeId, data }])),
      };
    },
    async noise() {
      const runs = await sql<{ write: string }>(
        ws,
        `select record_id::text || ' ' || record_version as write from tenant.workflow_runs
          where tenant_id = $1::uuid`,
      );
      const deliveries = await sql<{ write: string }>(
        ws,
        `select d.record_id::text || ' ' || (o.payload->>'version') as write
           from tenant.webhook_deliveries d
           join ${OUTBOX} o on o.tenant_id = d.tenant_id and o.id = d.event_id
          where d.tenant_id = $1::uuid`,
      );
      const received = receiver.received.map(
        ({ json }) => (json as { data: { record: { id: string } } }).data.record.id,
      );
      return {
        runs: runs.map(({ write }) => write).sort(),
        deliveries: deliveries.map(({ write }) => write).sort(),
        received: received.sort(),
      };
    },
    async close() {
      Object.assign(intakeAiHooks, model);
      setMockFixtures([]);
      await receiver.close();
      await closeJobsHarness();
      await clearQueueOf([ws.tenantId]);
      resetJobs();
      vi.unstubAllEnvs();
    },
  };
  return way;
}

/** Changes what the project may set off, past the API, which refuses it while a run is active. */
export const chooseBehindTheRun = (ws: Workspace, projectId: string, setsOff: NoiseKind[]) =>
  sql(
    ws,
    `update tenant.intake_projects set options = options || jsonb_build_object('setsOff', $3::jsonb)
      where tenant_id = $1::uuid and id = $2::uuid`,
    [projectId, JSON.stringify(setsOff)],
  );

interface LiveRow {
  id: string;
  typeId: string;
  version: number;
  data: Record<string, unknown>;
}
/** The live records of the workspace, in the order of their ids; of `typeIds` alone when given. */
const liveRecords = (ws: Workspace, typeIds: string[] | null = null): Promise<LiveRow[]> =>
  ws.db.read((tx) =>
    tx.query<LiveRow & Record<string, unknown>>(
      `select id::text as id, type_id::text as "typeId", version, data from ${recordTables()[0]}
        where tenant_id = $1::uuid and deleted_at is null
          and ($2::uuid[] is null or type_id = any($2::uuid[]))
        order by id`,
      [tx.tenantId, typeIds],
    ),
  );
