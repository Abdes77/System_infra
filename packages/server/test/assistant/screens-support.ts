// The test world of the screens: a small invented workspace (a repair shop for bicycles) with six
// roles, resolved the way `accessFor` resolves a member's access, without a database. What each
// role may see (`SEEN`, `SEEN_VIEWS`) and read (`READABLE`) is written by hand: a test that asked
// the code what a role may see would agree with every mistake of that code. `screen world` in
// `screens.test.ts` compares these tables with the resolved configuration and the policy.
//
// At the end of the file what the tests of the probe need: a store that records what it is asked
// (`probeStore`), and the access of a member of a real tenant (`memberContext`).
import {
  type ConfigInput,
  type ConfigObject,
  effectiveConfig,
  resolveConfig,
  rolesOf,
  toSchemaView,
} from '@erp/config';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { buildAccessPolicy } from '@erp/permissions';
import {
  GET_MANY_IDS_MAX,
  type ListQuery,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  type TotalsQuery,
  ValidationError,
} from '@erp/records';
import type { Expr } from '@erp/records/expr';
import { effectivePolicy, type FieldTypeKey } from '@erp/records/model';
import { deepFreeze } from '../../../config/test/gen.ts';
import catalogue from '../../src/ai/block-catalogue.json' with { type: 'json' };
import type { ScreenContext } from '../../src/assistant/screens.ts';
import { accessFor } from '../../src/context.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import type { Workspace } from '../procedures/support.ts';

/** The version of a block in the catalogue, which a stored node of today has; 1 for no block. */
export const versionOf = (type: string): number =>
  catalogue.find((e) => e.type === type)?.version ?? 1;

// ---------- ids (each made once with `newId`; the fixture files name them too) ----------

export const TYPE = {
  job: '01a2a0eb-d988-7462-a296-0a6f2349fdc3',
  bike: '01a2a0eb-d988-7463-9e9b-79ad79dd7fba',
  rider: '01a2a0eb-d988-7464-8d4c-f8ef1416b0a1',
  part: '01a2a0eb-d988-7465-9d87-1d28610f7822',
} as const;
export type WorldType = keyof typeof TYPE;

export const JOB = {
  title: '01a2a0eb-d988-7466-bed8-f6bd305a4350',
  note: '01a2a0eb-d988-7467-86b7-91b8eda51dc2',
  hours: '01a2a0eb-d988-7468-89b5-2aa62b5ee08d',
  /** Computed: reads `hours`. */
  effort: '01a2a0eb-d988-7469-ba6b-e75b36188fac',
  price: '01a2a0eb-d988-746a-8a44-69cf9e4387a9',
  state: '01a2a0eb-d988-746b-859c-9c262d14fb06',
  due: '01a2a0eb-d988-746c-b871-4f9efa434734',
  startsAt: '01a2a0eb-d988-746d-bb5f-c915e446295b',
  endsAt: '01a2a10d-be20-753c-b3f9-34491f04e899',
  urgent: '01a2a0eb-d988-746e-9c90-8d1edb69fdf3',
  tags: '01a2a0eb-d988-746f-bbe7-2c4ca36e3075',
  bike: '01a2a0eb-d988-7470-a58e-58539d4032a7',
  mechanic: '01a2a0eb-d988-7471-9b24-16b3d6d06f4b',
  unit: '01a2a0eb-d988-7472-805e-aefa309a448c',
  papers: '01a2a0eb-d988-7473-a8d4-902adfd9de59',
  company: '01a2a5a7-aaf5-766c-9f6e-cabb7f0a354d',
} as const;
export const BIKE = {
  name: '01a2a0eb-d988-7474-9fa3-1fffff2e3d4a',
  manual: '01a2a0eb-d988-7475-ba9a-1fec957bf99e',
  rider: '01a2a0eb-d988-7476-9671-cfa73797c719',
  parts: '01a2a0eb-d988-7477-8669-42b79e19b0cb',
} as const;
export const RIDER = {
  name: '01a2a0eb-d988-7478-80a1-e922e7528b31',
  email: '01a2a0eb-d988-7479-84e3-b3b8ee33f732',
  phone: '01a2a0eb-d988-747a-9ed6-1ae93046c18e',
} as const;
export const PART = {
  name: '01a2a0eb-d988-747b-8329-8ba5ee1d2271',
  stock: '01a2a0eb-d988-747c-8a6b-4898b9396c0c',
  colour: '01a2a0eb-d988-747d-a4c0-d4826f7a20fe',
} as const;

/** The options of `JOB.state`, `JOB.tags` and `PART.colour`. */
export const OPTION = {
  open: '01a2a0eb-d988-747e-ae05-15890ec30bdc',
  done: '01a2a0eb-d988-747f-8942-73a6423c718b',
  rush: '01a2a0eb-d988-7480-bb06-1e447e122be1',
  warranty: '01a2a0eb-d988-7481-ad05-174fa9f88c19',
  red: '01a2a0eb-d988-7482-ac89-13ddeb4fdea5',
  blue: '01a2a0eb-d988-7483-8ff3-a86e538ef115',
} as const;

export const VIEW = {
  /** Over jobs; names `title` and `state`. */
  openJobs: '01a2a0eb-d988-7484-930e-343b49dae623',
  /** Over parts; names `colour` and `stock`. */
  partsByColour: '01a2a0eb-d988-7485-97c7-fa353b3cf1f7',
} as const;

/** The member every context is made for, whatever the role. */
export const USER = { id: '01a2a0eb-d988-7486-b665-d22bea4d9f3e' } as const;

/** The records the stand-in store holds, by type. */
export const RECORD = {
  /** Owned by `USER`. */
  jobOwn: '01a2a0eb-d988-7487-a30c-f8ad4a428266',
  jobOther: '01a2a0eb-d988-7488-a251-1eca5e612fc0',
  jobUnowned: '01a2a0eb-d988-7489-93a7-5f63537c60d4',
  bikeRed: '01a2a0eb-d988-748a-a885-9b073b0f6301',
  bikeBlue: '01a2a0eb-d988-748b-aa23-13b6f762ebdd',
  riderAnn: '01a2a0eb-d988-748c-8ab2-0e8b67dcf98b',
  riderBob: '01a2a0eb-d988-748d-9951-a7cf80d9d7eb',
  partBell: '01a2a0eb-d988-748e-b305-b2ca9d016d0f',
  partChain: '01a2a0eb-d988-748f-ba49-9c1a6dcb2aeb',
} as const;

export const WORLD_ROLES = [
  /** Sees everything. */
  'full',
  /** Does not see the price, state, due date and hours of a job. */
  'hidden',
  /** Has no rule for riders. */
  'noRider',
  /** May create parts and not read them. */
  'createOnly',
  /** Reads only the jobs the member owns. */
  'conditional',
  /** Has no rule at all. */
  'none',
] as const;
export type WorldRole = (typeof WORLD_ROLES)[number];
const ROLE_ID: Record<WorldRole, string> = {
  full: '01a2a0eb-d988-7490-9bdf-7567eeda6b07',
  hidden: '01a2a0eb-d988-7491-8b83-daf3bf1f5914',
  noRider: '01a2a0eb-d988-7492-b589-52e840c21b14',
  createOnly: '01a2a0eb-d988-7493-b924-42e344f9c169',
  conditional: '01a2a0eb-d988-7494-906d-db97fb6d19c2',
  none: '01a2a0eb-d988-7495-adbe-006a72543954',
};

// ---------- what each role may see: by hand, never computed ----------

const EVERY_BIKE_FIELD = [BIKE.name, BIKE.manual, BIKE.rider, BIKE.parts];
const EVERY_RIDER_FIELD = [RIDER.name, RIDER.email, RIDER.phone];
const EVERY_PART_FIELD = [PART.name, PART.stock, PART.colour];
const EVERY_JOB_FIELD = [
  JOB.title,
  JOB.note,
  JOB.hours,
  JOB.effort,
  JOB.price,
  JOB.state,
  JOB.due,
  JOB.startsAt,
  JOB.endsAt,
  JOB.urgent,
  JOB.tags,
  JOB.bike,
  JOB.mechanic,
  JOB.unit,
  JOB.company,
  JOB.papers,
];

/**
 * Role to the id of each record type the role reads to the ids of the custom fields it sees there.
 * A type that is not named is one the role may not see; the system fields are seen on each named
 * type.
 */
export const SEEN: Record<WorldRole, Record<string, readonly string[]>> = {
  full: {
    [TYPE.job]: EVERY_JOB_FIELD,
    [TYPE.bike]: EVERY_BIKE_FIELD,
    [TYPE.rider]: EVERY_RIDER_FIELD,
    [TYPE.part]: EVERY_PART_FIELD,
  },
  hidden: {
    // Without price, state, due and hours, and without `effort`, which is computed from hours.
    [TYPE.job]: [
      JOB.title,
      JOB.note,
      JOB.startsAt,
      JOB.endsAt,
      JOB.urgent,
      JOB.tags,
      JOB.bike,
      JOB.mechanic,
      JOB.unit,
      JOB.company,
      JOB.papers,
    ],
    [TYPE.bike]: EVERY_BIKE_FIELD,
    [TYPE.rider]: EVERY_RIDER_FIELD,
    [TYPE.part]: EVERY_PART_FIELD,
  },
  noRider: {
    [TYPE.job]: EVERY_JOB_FIELD,
    [TYPE.bike]: EVERY_BIKE_FIELD,
    [TYPE.part]: EVERY_PART_FIELD,
  },
  createOnly: {
    [TYPE.job]: EVERY_JOB_FIELD,
    [TYPE.bike]: EVERY_BIKE_FIELD,
    [TYPE.rider]: EVERY_RIDER_FIELD,
  },
  conditional: {
    [TYPE.job]: EVERY_JOB_FIELD,
    [TYPE.bike]: EVERY_BIKE_FIELD,
    [TYPE.rider]: EVERY_RIDER_FIELD,
    [TYPE.part]: EVERY_PART_FIELD,
  },
  none: {},
};

/**
 * Role to the ids of the saved views it may see: those over a type it reads that name no hidden
 * field. The configuration of `createOnly` holds the view over parts as well, as it holds the
 * type: `views` alone does not say that a view may be used.
 */
export const SEEN_VIEWS: Record<WorldRole, readonly string[]> = {
  full: [VIEW.openJobs, VIEW.partsByColour],
  hidden: [VIEW.partsByColour],
  noRider: [VIEW.openJobs, VIEW.partsByColour],
  createOnly: [VIEW.openJobs],
  conditional: [VIEW.openJobs, VIEW.partsByColour],
  none: [],
};

const EVERY_JOB = [RECORD.jobOwn, RECORD.jobOther, RECORD.jobUnowned];
const EVERY_BIKE = [RECORD.bikeRed, RECORD.bikeBlue];
const EVERY_RIDER = [RECORD.riderAnn, RECORD.riderBob];
const EVERY_PART = [RECORD.partBell, RECORD.partChain];

/** Role to the id of each record type to the ids of the records the role reads. */
export const READABLE: Record<WorldRole, Record<string, readonly string[]>> = {
  full: {
    [TYPE.job]: EVERY_JOB,
    [TYPE.bike]: EVERY_BIKE,
    [TYPE.rider]: EVERY_RIDER,
    [TYPE.part]: EVERY_PART,
  },
  hidden: {
    [TYPE.job]: EVERY_JOB,
    [TYPE.bike]: EVERY_BIKE,
    [TYPE.rider]: EVERY_RIDER,
    [TYPE.part]: EVERY_PART,
  },
  noRider: { [TYPE.job]: EVERY_JOB, [TYPE.bike]: EVERY_BIKE, [TYPE.part]: EVERY_PART },
  createOnly: { [TYPE.job]: EVERY_JOB, [TYPE.bike]: EVERY_BIKE, [TYPE.rider]: EVERY_RIDER },
  conditional: {
    [TYPE.job]: [RECORD.jobOwn],
    [TYPE.bike]: EVERY_BIKE,
    [TYPE.rider]: EVERY_RIDER,
    [TYPE.part]: EVERY_PART,
  },
  none: {},
};

// ---------- the configuration ----------

const named = (en: string) => ({ en });
const recordType = (key: WorldType, plural: string, labelFieldId: string) =>
  ({
    id: TYPE[key],
    kind: 'record_type',
    key,
    rev: 1,
    body: { name: named(key), pluralName: named(plural), storage: 'json', labelFieldId },
  }) as ConfigObject;

type FieldRow = [id: string, key: string, type: FieldTypeKey, more?: Record<string, unknown>];
const fieldsOf = (typeId: string, rows: FieldRow[]) =>
  rows.map(
    ([id, key, type, more], i) =>
      ({
        id,
        kind: 'field',
        key,
        rev: 1,
        body: { typeId, type, name: named(key), order: (i + 1) * 10, ...more },
      }) as ConfigObject,
  );
const options = (...keys: (keyof typeof OPTION)[]) => ({
  options: keys.map((key) => ({ id: OPTION[key], label: named(key) })),
});

const ALL = { allow: true };
const EVERYTHING = { read: ALL, create: ALL, update: ALL, delete: ALL };
/** The condition under which the role `conditional` reads a job. */
export const OWN_JOBS: Expr = {
  v: 1,
  root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
};
const RULES: Record<WorldRole, Record<string, unknown>> = {
  full: {
    [TYPE.job]: EVERYTHING,
    [TYPE.bike]: EVERYTHING,
    [TYPE.rider]: EVERYTHING,
    [TYPE.part]: EVERYTHING,
  },
  hidden: {
    [TYPE.job]: {
      ...EVERYTHING,
      fields: {
        [JOB.price]: 'hidden',
        [JOB.state]: 'hidden',
        [JOB.due]: 'hidden',
        [JOB.hours]: 'hidden',
      },
    },
    [TYPE.bike]: { read: ALL },
    [TYPE.rider]: { read: ALL },
    [TYPE.part]: { read: ALL },
  },
  noRider: {
    [TYPE.job]: { read: ALL },
    [TYPE.bike]: { read: ALL },
    [TYPE.part]: { read: ALL },
  },
  createOnly: {
    [TYPE.job]: { read: ALL },
    [TYPE.bike]: { read: ALL },
    [TYPE.rider]: { read: ALL },
    [TYPE.part]: { create: ALL },
  },
  conditional: {
    [TYPE.job]: { read: { allow: true, when: OWN_JOBS } },
    [TYPE.bike]: { read: ALL },
    [TYPE.rider]: { read: ALL },
    [TYPE.part]: { read: ALL },
  },
  none: {},
};

const OBJECTS: ConfigObject[] = [
  recordType('job', 'jobs', JOB.title),
  ...fieldsOf(TYPE.job, [
    [JOB.title, 'title', 'text'],
    [JOB.note, 'note', 'longText'],
    [JOB.hours, 'hours', 'number'],
    [JOB.effort, 'effort', 'number', { computed: { formula: 'hours * 2' } }],
    [JOB.price, 'price', 'money'],
    [JOB.state, 'state', 'choice', options('open', 'done')],
    [JOB.due, 'due', 'date'],
    [JOB.startsAt, 'starts_at', 'dateTime'],
    [JOB.endsAt, 'ends_at', 'dateTime'],
    [JOB.urgent, 'urgent', 'boolean'],
    [JOB.tags, 'tags', 'multiChoice', options('rush', 'warranty')],
    [JOB.bike, 'bike', 'reference', { targetTypeId: TYPE.bike }],
    [JOB.mechanic, 'mechanic', 'user'],
    [JOB.unit, 'unit', 'orgUnit'],
    [JOB.company, 'company', 'legalEntity'],
    [JOB.papers, 'papers', 'attachment'],
  ]),
  recordType('bike', 'bikes', BIKE.name),
  ...fieldsOf(TYPE.bike, [
    [BIKE.name, 'name', 'text'],
    [BIKE.manual, 'manual', 'url'],
    [BIKE.rider, 'rider', 'reference', { targetTypeId: TYPE.rider }],
    [BIKE.parts, 'parts', 'multiReference', { targetTypeId: TYPE.part }],
  ]),
  recordType('rider', 'riders', RIDER.name),
  ...fieldsOf(TYPE.rider, [
    [RIDER.name, 'name', 'text'],
    [RIDER.email, 'email', 'email'],
    [RIDER.phone, 'phone', 'phone'],
  ]),
  recordType('part', 'parts', PART.name),
  ...fieldsOf(TYPE.part, [
    [PART.name, 'name', 'text'],
    [PART.stock, 'stock', 'number'],
    [PART.colour, 'colour', 'choice', options('red', 'blue')],
  ]),
  {
    id: VIEW.openJobs,
    kind: 'view',
    key: 'open_jobs',
    rev: 1,
    body: {
      name: named('Open jobs'),
      typeId: TYPE.job,
      columns: [JOB.title],
      filter: {
        v: 1,
        root: { op: 'eq', left: { field: JOB.state }, right: { value: OPTION.open } },
      },
    },
  },
  {
    id: VIEW.partsByColour,
    kind: 'view',
    key: 'parts_by_colour',
    rev: 1,
    body: {
      name: named('Parts by colour'),
      typeId: TYPE.part,
      groupBy: { field: PART.colour },
      measures: [{ fn: 'sum', field: PART.stock }],
    },
  },
  ...WORLD_ROLES.map(
    (role) =>
      ({
        id: ROLE_ID[role],
        kind: 'role',
        key: `r_${role.toLowerCase()}`,
        rev: 1,
        body: { name: named(role), grants: {}, rules: RULES[role] },
      }) as ConfigObject,
  ),
];

/**
 * The features that are on. `ai.chat` is one of them on purpose: the block `chat` is refused in a
 * screen because it is not in the list, not because its feature is off.
 */
export const WORLD_FEATURES = ['core', 'calendar.view', 'views.core', 'ai.chat'] as const;

/** The stack every role is resolved from. */
export const WORLD: ConfigInput = deepFreeze({
  layers: [
    {
      templateId: '01a2a0eb-d988-7496-9d29-1e02171e76fd',
      version: 1,
      doc: { schemaVersion: 2, objects: OBJECTS },
    },
  ],
  doc: { schemaVersion: 2, objects: [] },
  features: [...WORLD_FEATURES],
});

// ---------- the context of a role ----------

/** The store of a role: `getMany` answers from `READABLE`, everything else throws. */
export interface StandInStore extends RecordStore {
  /** Every call of `getMany`, in order, with a copy of its arguments. */
  readonly calls: { typeId: string; ids: string[] }[];
}
export type WorldContext = Pick<TenantContext, 'config' | 'policy' | 'schema' | 'features'> & {
  store: StandInStore;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const AT = '2026-01-05T09:00:00.000Z';
/** A record without a value: what a value is concerns no test of a screen. */
const rowOf = (typeId: string, id: string): RecordRow => ({
  id,
  typeId,
  ownerId: id === RECORD.jobOwn ? USER.id : null,
  createdAt: AT,
  createdBy: null,
  updatedAt: AT,
  updatedBy: null,
  version: 1,
  values: {},
});

function standInStore(role: WorldRole): StandInStore {
  const calls: StandInStore['calls'] = [];
  const notHere = async (): Promise<never> => {
    throw new Error('the stand-in store of the screen tests knows getMany only');
  };
  return {
    calls,
    // As the store of `@erp/records` answers it (`store/get.ts`), in the same order of its checks.
    async getMany(typeId, ids) {
      calls.push({ typeId, ids: [...ids] });
      if (!Object.values<string>(TYPE).includes(typeId)) {
        throw new NotFoundError('unknown record type');
      }
      const readable = READABLE[role][typeId];
      if (!readable) return [];
      if (ids.length > GET_MANY_IDS_MAX) {
        throw new ValidationError([{ path: 'ids', code: 'out_of_range' }]);
      }
      return [...new Set(ids)]
        .filter((id) => UUID.test(id) && readable.includes(id))
        .map((id) => rowOf(typeId, id));
    },
    list: notHere,
    get: notHere,
    totals: notHere,
    labels: notHere,
    create: notHere,
    update: notHere,
    remove: notHere,
    history: notHere,
    computed: notHere,
    recompute: notHere,
    allows: notHere,
  };
}

const effective = effectiveConfig(WORLD);
const schema = toSchemaView(effective);
/** Resolved once for each role and frozen: no test can change what the next one reads. */
const ACCESS = Object.fromEntries(
  WORLD_ROLES.map((role) => {
    const held = [ROLE_ID[role]];
    const built = buildAccessPolicy(rolesOf(effective, held), USER);
    return [
      role,
      deepFreeze({
        config: resolveConfig(WORLD, held, USER),
        schema,
        policy: effectivePolicy(built, schema),
        features: WORLD.features,
      }),
    ];
  }),
) as Record<WorldRole, Omit<WorldContext, 'store'>>;

/** The context of a member who holds this one role, with a store that has counted no call yet. */
export const contextOf = (role: WorldRole): WorldContext => ({
  ...ACCESS[role],
  store: standInStore(role),
});

// ---------- for the tests of the probe ----------

/** One call of a screen's query, as the store got it. */
export type AskedCall =
  | { list: ListQuery }
  | { totals: TotalsQuery }
  | { getMany: { typeId: string; ids: string[] } };

/** A store that records the queries it is asked, in order, and answers them all. */
export interface ProbeStore extends RecordStore {
  readonly asked: AskedCall[];
  /** The calls without an answer now, and the most there ever were. */
  open: number;
  mostOpen: number;
}

/**
 * The context of a role over a `ProbeStore`. `before` runs in each call, with its position: what
 * it throws or rejects with is the answer, and the call stays open as long as its promise.
 */
export function probeContext(
  before: (call: AskedCall, position: number) => unknown = () => undefined,
  role: WorldRole = 'full',
): ScreenContext & { store: ProbeStore } {
  const context = contextOf(role);
  const ask = async <T>(call: AskedCall, answer: () => T | Promise<T>): Promise<T> => {
    store.asked.push(structuredClone(call));
    store.open += 1;
    store.mostOpen = Math.max(store.mostOpen, store.open);
    try {
      await before(call, store.asked.length - 1);
      return await answer();
    } finally {
      store.open -= 1;
    }
  };
  const store: ProbeStore = {
    ...context.store,
    asked: [],
    open: 0,
    mostOpen: 0,
    list: (q) => ask({ list: q }, () => ({ rows: [], nextCursor: null })),
    totals: (q) => ask({ totals: q }, () => ({ groups: [], truncated: false })),
    getMany: (typeId, ids) =>
      ask({ getMany: { typeId, ids } }, () => context.store.getMany(typeId, ids)),
  };
  return { ...context, store };
}

/** What a screen reads of the request of the member `userId` of a real tenant. */
export async function memberContext(ws: Workspace, userId: string): Promise<ScreenContext> {
  const features = (await platformApi().tenant_runtime(ws.tenantId))?.features ?? [];
  const { config, policy, schema, store } = await accessFor({
    tenantId: ws.tenantId,
    user: { id: userId },
    features,
    db: ws.db,
    actor: { userId, staffId: null, requestId: `screens-test-${newId()}` },
  });
  return { config, policy, schema, features, store };
}

/** The 95th percentile of `samples` (nearest rank). */
export function p95(samples: readonly number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1] ?? Number.NaN;
}
