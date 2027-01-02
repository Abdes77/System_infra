// The client of an import's set-up, as a screen or another program would be it (autobuild/SPEC.md
// Q40.525, Q40.526): it is given the id of a project, asks the server where the set-up stands, and goes
// on from there, to its end (`setUp`) or back to where it began (`takeBack`). It holds nothing between two
// lives, so a client that was cut off is one that is called again. All it knows of the server is what
// `Send` answers; what only a person can say, it asks of `Asks`.
//
// Below the client: the wire it is tried on, which can be cut, and what every such test starts from: a
// workspace on the CRM template and the tables, words and plan of an old system.
import type { DraftOp } from '@erp/config';
import type { IntakePlan, PlanField, PlanIssue, TargetType } from '@erp/intake';
import type { SourceField } from '../../src/intake/sources/define.ts';
import { addSourceInfo } from '../../src/intake/stage.ts';
import type { SetupItem } from '../../src/intake-setup/index.ts';
import { testApp } from '../../src/testing.ts';
import { CRM } from '../intake-setup/support.ts';
import {
  call,
  fills,
  makePlace,
  newOptions,
  type Person,
  type Place,
  planOf,
  type SetupWorld,
  table,
} from '../isolation/intake-setup-cases/support.ts';
import { crmVersion, ROLE_IDS } from '../procedures/support.ts';
import { addRun, inChange, okOf, type Reply, sql, stageTables, type Tables } from './support.ts';

// ---------- the client ----------

/** Sends one call and gives its answer; it throws `NoAnswer` when none came. */
export type Send = (path: string, input: object) => Promise<Reply>;
/** The call may have been carried out or not: nobody was told. */
export class NoAnswer extends Error {}

export interface Look {
  appName?: string;
  logoFileId?: string;
}
/** What a person sets for one item. */
export type Choice = Pick<SetupItem, 'key' | 'choice' | 'mapTo' | 'order'> & {
  /** What a new record type or field is called. */
  label?: string;
  /** What options are called that have no name, by the keys of the item's `optionNames`. */
  optionNames?: Record<string, string>;
};
/** What the person at the screen says, asked only when the server does not have it yet. */
export interface Asks {
  plan: () => IntakePlan;
  look?: () => Look;
  /**
   * What becomes of the items, when there is one of which the person may not have the thing made, or one
   * with an option whose name is open.
   */
  choices?: (items: readonly SetupItem[]) => Choice[];
}

/** What `intake.setup.get`, `.propose` and `.save` answer, as far as it is read here. */
export interface View {
  revision: string;
  state: 'proposed' | 'settled';
  planVersion: number;
  current: boolean;
  items: SetupItem[];
  look: Look | null;
  problems: { key: string; code: string }[];
  more: number;
  passedOver: number;
  may: { create: boolean; roles: boolean; look: boolean };
  undo: {
    possible: boolean;
    toVersion: number | null;
    expectedVersion: number | null;
    next: 'rollback' | 'revert' | null;
    reason?: 'later_version' | 'records_stand' | 'records_kept';
  };
}
export interface PlanView {
  plan: IntakePlan | null;
  planVersion: number;
  issues: PlanIssue[];
  targets: TargetType[];
  needs: { types: number; fields: number; options: number };
}
type Ops =
  | { state: 'ready'; baseVersion: number; expectedRev: number; batches: DraftOp[][] }
  | { state: 'nothing' }
  | { state: 'not_allowed'; missing: { features: string[]; grants: string[] } }
  | { state: 'not_ready'; problems: View['problems'] }
  | { state: 'draft_open'; own: false }
  | { state: 'draft_open'; own: true; expectedRev: number };

/** How it ended: settled, or what a person has to look at first. */
export type End =
  | { state: 'settled'; plan: PlanView }
  | { state: 'draft_open' | 'not_allowed' | 'not_ready' };
/** How the way back ended: nothing is left to take back, or why it cannot be. */
export type BackEnd = { state: 'back' | NonNullable<View['undo']['reason']> };

class Refused extends Error {
  constructor(
    path: string,
    readonly status: number,
    data: unknown,
  ) {
    super(`${path} was answered ${status}: ${JSON.stringify(data)}`);
  }
}
/** How often the client asks anew because somebody was faster; on the way back, how many steps it tries. */
const TURNS = 4;

/** Calls on the project: sent once more when no answer came, as it was. */
function asker(send: Send, projectId: string) {
  return async <T>(path: string, input: object = {}): Promise<T> => {
    const given = path.startsWith('intake.') ? { projectId, ...input } : input;
    const { status, data } = await send(path, given).catch((error: unknown) => {
      if (error instanceof NoAnswer) return send(path, given);
      throw error;
    });
    if (status !== 200) throw new Refused(path, status, data);
    return data as T;
  };
}
type Ask = ReturnType<typeof asker>;

/** Brings the set-up of a project to its end from wherever it stands. */
export async function setUp(send: Send, projectId: string, asks: Asks): Promise<End> {
  const ask = asker(send, projectId);
  for (let turn = 1; ; turn++) {
    try {
      return await goOn(ask, asks);
    } catch (error) {
      // What the client knew is not so any more: it asks where things stand.
      if (!(error instanceof Refused) || error.status !== 409 || turn === TURNS) throw error;
    }
  }
}

async function goOn(ask: Ask, asks: Asks): Promise<End> {
  let { plan, planVersion } = await ask<PlanView>('intake.plan.get');
  if (plan === null) {
    const save = { expectedVersion: planVersion, plan: asks.plan() };
    ({ plan, planVersion } = await ask<PlanView>('intake.plan.save', save));
  }
  let view = await ask<View | null>('intake.setup.get');
  if (view === null || !view.current) {
    view = await ask<View>('intake.setup.propose', { planVersion });
  }
  if (view.state !== 'settled') {
    if (view.look === null && asks.look) {
      const save = { expectedRevision: view.revision, choices: [], look: asks.look() };
      view = await ask<View>('intake.setup.save', save);
    }
    view = await choose(ask, asks, view);
    let stopped = await publish(ask, view.revision);
    // A name nobody gives is not found by asking again.
    if (stopped?.state === 'not_ready' && !hasOpenNames(view)) {
      // The workspace is another one than when this was proposed: once more on what there is now.
      view = await choose(ask, asks, await ask<View>('intake.setup.propose', { planVersion }));
      stopped = await publish(ask, view.revision);
    }
    if (stopped) return stopped;
    await ask('intake.setup.settle', { expectedRevision: view.revision });
  }
  return { state: 'settled', plan: await ask<PlanView>('intake.plan.get') };
}

/** Stores what the person says of the items, where something is to be said of them. */
async function choose(ask: Ask, asks: Asks, view: View): Promise<View> {
  if (!asks.choices || !(asksTooMuch(view) || hasOpenNames(view))) return view;
  const save = { expectedRevision: view.revision, choices: asks.choices(view.items) };
  return ask<View>('intake.setup.save', save);
}

/** Whether an item adds an option of which only the id is known. */
const hasOpenNames = ({ items }: View): boolean =>
  items.some(({ notes }) => notes.includes('names_open'));

/** Whether an item is to make or add something this person may not have made. */
const asksTooMuch = ({ items, may }: View): boolean =>
  items.some(({ kind, choice, order }) => {
    if (kind === 'look') return choice !== 'leave' && !may.look;
    const adds = choice === 'create' || (choice === 'map' && order !== undefined);
    return adds && !(kind === 'type' ? may.roles : may.create);
  });

/** Publishes what the set-up still lacks; answers only when it may not. */
async function publish(ask: Ask, expectedRevision: string): Promise<End | undefined> {
  let ops = await ask<Ops>('intake.setup.ops', { expectedRevision });
  if (ops.state === 'draft_open' && ops.own) {
    // What a client before this one left: begun anew, for nobody knows how far it came.
    await ask('builder.draftDiscard', { expectedRev: ops.expectedRev });
    ops = await ask<Ops>('intake.setup.ops', { expectedRevision });
  }
  if (ops.state === 'nothing') return undefined;
  if (ops.state !== 'ready') return { state: ops.state };
  let { expectedRev } = ops;
  for (const batch of ops.batches) {
    const applied = { expectedRev, ops: batch };
    ({ rev: expectedRev } = await ask<{ rev: number }>('builder.draftApply', applied));
  }
  await ask('builder.publish', { baseVersion: ops.baseVersion, expectedRev });
  return undefined;
}

/**
 * Takes the last settled round of a project back from wherever that stands. The view alone says what is
 * next: after each call, whatever it answered, the client looks again.
 */
export async function takeBack(send: Send, projectId: string): Promise<BackEnd> {
  const ask = asker(send, projectId);
  let refused: unknown;
  for (let steps = 0; ; steps++) {
    const view = await ask<View | null>('intake.setup.get');
    if (view === null || view.undo.next === null) return { state: view?.undo.reason ?? 'back' };
    // Only now, for the last step may have been the one that ended it.
    if (steps === TURNS) throw refused ?? new Error('the way back does not end');
    const { next, toVersion, expectedVersion } = view.undo;
    try {
      if (next === 'rollback') await ask('builder.rollback', { toVersion, expectedVersion });
      else await ask('intake.setup.revert', { expectedRevision: view.revision });
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      refused = error;
    }
  }
}

// ---------- the wire ----------

/** The client is gone: nothing after this call was sent. */
export class Cut extends Error {}

export interface Wire {
  send: Send;
  /** Every call that was carried out, in its order: its path, and the status when it was refused. */
  trace: string[];
}
/** The calls of `who` on the workspace. */
export function wireOf(
  place: Place,
  who: Person,
  how: {
    /** The client is cut off once this many calls were answered. */
    cutAfter?: number;
    /** The answer to the first call of each of these paths is lost. */
    lose?: readonly string[];
    /** What happens before the first call of a path. */
    before?: Record<string, () => Promise<unknown>>;
  } = {},
): Wire {
  const trace: string[] = [];
  const toLose = new Set(how.lose);
  const before = new Map(Object.entries(how.before ?? {}));
  const send: Send = async (path, input) => {
    const first = before.get(path);
    before.delete(path);
    await first?.();
    const { status, data } = (await call(place, who, path, { ...input })) as Reply;
    trace.push(status === 200 ? path : `${path} ${status}`);
    if (trace.length === how.cutAfter) throw new Cut(`cut after ${path}`);
    if (toLose.delete(path)) throw new NoAnswer(path);
    // `callAs` gives an answer of null with its envelope.
    return { status, data: data !== null && 'json' in data && data.json === null ? null : data };
  };
  return { send, trace };
}

// ---------- the workspace ----------

const app = { app: testApp() } as SetupWorld;
export type Here = Place<'owner' | 'colleague'>;
/**
 * A workspace on the CRM template with two administrators, whose role holds `customize`. `owner`: another
 * role for the first of them; `builder`: whether the workspace has the builder.
 */
export const crmPlace = async ({
  owner = ROLE_IDS.admin,
  builder = true,
}: {
  owner?: string;
  builder?: boolean;
} = {}): Promise<Here> =>
  makePlace(app, {
    pins: [{ templateId: CRM.id, version: await crmVersion() }],
    doc: { schemaVersion: 1, objects: [] },
    people: { owner, colleague: ROLE_IDS.admin },
    // `intake.core` and `money.entities` too: the plan holds them only once the world of the isolation
    // suite was made.
    features: { 'intake.core': true, 'money.entities': true, builder, 'builder.theme': builder },
  });

// ---------- the old system ----------

/** The answer to `asks.look`. */
export const LOOK: Look = { appName: 'Harbour Works' };

/** What a connected source says of itself, by the kind of source info. */
export interface Words {
  fields: { object: string; items: object[] }[];
  pipelines: { object: string; items: object[] }[];
}
export interface OldSystem {
  tables: Tables;
  words: Words;
  plan: IntakePlan;
}

type FieldKind = SourceField['type'];
const said = (column: string, type: FieldKind, more: object = {}) => ({
  key: column.toLowerCase(),
  column,
  label: column,
  custom: false,
  type,
  ...more,
});
/** A column that becomes a new field of the same name, whose key in the plan is made of it. */
const fresh = (
  column: string,
  type: TargetType['fields'][number]['type'],
  transform?: PlanField['transform'],
) =>
  fills(
    column,
    { newField: { key: `x_${column.toLowerCase().replaceAll(' ', '_')}`, type, label: column } },
    transform,
  );
const number: PlanField['transform'] = { kind: 'number', decimal: '.' };
/** Each cell is the option of its own name. */
const each = (...cells: string[]) =>
  newOptions(Object.fromEntries(cells.map((cell) => [cell, cell])));
/** Its key in the plan is of the table; the set-up makes the one that is published from the label. */
const newType = (key: string, label: string) => ({ newType: { key, label } });

type Outcome = 'open' | 'won' | 'lost';
/** Two pipelines of six stages: "Quote sent" stands in both, and each has its own won and lost. */
const PIPELINES: { id: string; label: string; stages: [label: string, outcome?: Outcome][] }[] = [
  {
    id: '1',
    label: 'Sales',
    stages: [
      ['First call'],
      // The template has this one.
      ['Qualified'],
      ['Quote sent'],
      ['Talks'],
      ['Signed', 'won'],
      ['Dropped', 'lost'],
    ],
  },
  {
    id: '2',
    label: 'Service',
    stages: [
      ['Booked'],
      ['Quote sent'],
      ['Planned'],
      ['Under way'],
      ['Paid', 'won'],
      ['Refused', 'lost'],
    ],
  },
];
const stageId = (pipeline: string, n: number): string => `${pipeline}0${n + 1}`;
/** What the rows hold for each stage with an outcome. */
export const CLOSED: Record<'won' | 'lost', string[]> = {
  won: [stageId('1', 4), stageId('2', 4)],
  lost: [stageId('1', 5), stageId('2', 5)],
};
export const STAGE_IDS = PIPELINES.flatMap(({ id, stages }) =>
  stages.map((_, n) => stageId(id, n)),
);

/**
 * An old system with boilers, jobs and properties, which the template knows nothing of, and deals in two
 * pipelines. The rows hold a stage by its id; its name and outcome are known from the words alone.
 */
export const OLD_SYSTEM: OldSystem = {
  tables: {
    boilers: {
      Id: ['b1', 'b2', 'b3'],
      Name: ['Combi 24', 'Combi 30', 'Cellar 90'],
      Price: ['1200', '35.5', '9'],
      Category: ['Heating', 'Parts', 'Supplies'],
    },
    properties: {
      Id: ['a1', 'a2'],
      Address: ['1 Harbour Street', '2 Harbour Street'],
      Rooms: ['4', '12'],
      Use: ['Home', 'Office'],
    },
    jobs: {
      Id: ['j1', 'j2'],
      Title: ['Fit the boiler', 'Yearly check'],
      Starts: ['2026-03-01', '2026-04-15'],
      Property: ['a1', 'a2'],
    },
    deals: {
      Id: STAGE_IDS.map((id) => `d${id}`),
      Name: STAGE_IDS.map((id) => `Deal ${id}`),
      'Pipeline id': STAGE_IDS.map((id) => id.slice(0, 1)),
      Stage: STAGE_IDS,
    },
  },
  words: {
    fields: [
      {
        object: 'deals',
        items: [
          said('Pipeline id', 'reference', { key: 'pipeline_id', label: 'Pipeline' }),
          said('Stage', 'reference'),
        ],
      },
      {
        object: 'boilers',
        items: [
          said('Category', 'choice', {
            options: ['Heating', 'Parts', 'Supplies'].map((label) => ({ value: label, label })),
          }),
        ],
      },
    ],
    pipelines: [
      {
        object: 'deals',
        items: PIPELINES.map(({ id, label, stages }) => ({
          id,
          label,
          object: 'deals',
          field: 'pipeline_id',
          stages: stages.map(([name, outcome = 'open'], n) => ({
            id: stageId(id, n),
            label: name,
            order: n + 1,
            outcome,
          })),
        })),
      },
    ],
  },
  plan: planOf(
    {
      ...table(
        'boilers',
        newType('x_boilers', 'Boiler'),
        fresh('Name', 'text'),
        fresh('Price', 'number', number),
        fresh('Category', 'choice', each('Heating', 'Parts', 'Supplies')),
      ),
      sourceId: 'Id',
    },
    {
      ...table(
        'properties',
        newType('x_properties', 'Property'),
        fresh('Address', 'text'),
        fresh('Rooms', 'number', number),
        fresh('Use', 'choice', each('Home', 'Office')),
      ),
      sourceId: 'Id',
    },
    {
      ...table(
        'jobs',
        newType('x_jobs', 'Job'),
        fresh('Title', 'text'),
        fresh('Starts', 'date', { kind: 'date', format: 'yyyy-MM-dd' }),
        fresh('Property', 'reference', {
          kind: 'reference',
          object: 'properties',
          by: 'sourceId',
        }),
      ),
      sourceId: 'Id',
    },
    {
      ...table(
        'deals',
        { typeKey: 'deal' },
        fills('Name', { fieldKey: 'name' }),
        fills('Stage', { fieldKey: 'stage' }, each(...STAGE_IDS)),
        fresh('Pipeline id', 'choice', each('1', '2')),
      ),
      sourceId: 'Id',
    },
  ),
};

/**
 * A project of the person into which `old` was read, without a plan: its tables and words as a collect
 * leaves them.
 */
export async function projectWith(
  place: Place,
  who: Person,
  { tables, words }: Pick<OldSystem, 'tables' | 'words'>,
): Promise<string> {
  const made = await call(place, who, 'intake.projects.create', { name: 'Old system' });
  const { projectId } = okOf(made as Reply);
  await stageTables({ tenantId: place.home.tenantId }, projectId, tables);
  await sayWords(place, projectId, words);
  return projectId;
}

/** The source says this of itself, in a collect of its own. */
export async function sayWords(place: Place, projectId: string, words: Words): Promise<void> {
  const at = { tenantId: place.home.tenantId };
  const runId = await addRun(at, { projectId, kind: 'collect', state: 'running' });
  for (const kind of ['fields', 'pipelines'] as const) {
    for (const { object, items } of words[kind]) {
      await inChange(at, (tx) =>
        addSourceInfo(tx, { projectId, runId, seq: 0, kind, object, items: items as never }),
      );
    }
  }
  await sql(
    at,
    `update tenant.intake_runs set state = 'done', finished_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [runId],
  );
}
