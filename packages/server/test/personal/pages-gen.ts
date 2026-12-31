// Generated own pages against the rights of the moment (TUP3S04; docs/design/part-47.md section 12,
// KUP10). `rightsWorld` makes a real workspace of the bicycle world of ../assistant/screens-support.ts
// and saves generated pages in it for members who may see everything. `judgeOpened` takes rights away,
// a round at a time, reads each page of the round, judges **that answer**, gives the right back and
// judges once more. What may be in an answer it knows from the tables `SEEN` and `READABLE`, written
// by hand, and never from the code; the reader is its argument, so a wrong one can be given to it.
//
// No vitest import: the measure under tools/kpi loads this file too.
import { performance } from 'node:perf_hooks';
import type { ScreenDoc } from '@erp/api-contract/screen';
import {
  type ConfigInput,
  type ConfigObject,
  effectiveConfig,
  resolveConfig,
  rolesOf,
  toSchemaView,
} from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { buildAccessPolicy } from '@erp/permissions';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { effectivePolicy } from '@erp/records/model';
import { checkScreen } from '../../src/assistant/screens.ts';
import { seedTenant, signInAs, type TestApp, testApp } from '../../src/testing.ts';
import { grant } from '../ai/support.ts';
import {
  type AnyNode,
  generateScreens,
  nodesOf,
  rootOf,
  signature,
  valuesIn,
  WORLD_IDS,
  withoutMade,
} from '../assistant/screens-gen.ts';
import {
  BIKE,
  JOB,
  memberContext,
  OPTION,
  PART,
  READABLE,
  RECORD,
  RIDER,
  SEEN,
  TYPE,
  WORLD,
  WORLD_FEATURES,
  WORLD_ROLES,
  type WorldRole,
} from '../assistant/screens-support.ts';
import type { Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

const actor = { userId: null, staffId: null, requestId: 'pages-gen' };

// ---------- what a member may see: by hand ----------

/** What a member may see and read: ids of types with those of their fields, and with those of their records. */
export interface Reach {
  seen: Readonly<Record<string, readonly string[]>>;
  readable: Readonly<Record<string, readonly string[]>>;
}
/** A right that goes: another role for the members of the round, or objects out of the configuration. */
export interface Round extends Reach {
  name: string;
  role: WorldRole;
  /** Ids of fields and record types the configuration is published without. */
  gone: readonly string[];
}

const without = (ids: readonly string[], gone: readonly string[]) =>
  ids.filter((id) => !gone.includes(id));
const { [TYPE.bike]: _seenBikes, ...seenBesideBikes } = SEEN.full;
const { [TYPE.bike]: _readBikes, ...readBesideBikes } = READABLE.full;

const ofRole = (role: WorldRole): Round => ({
  name: role,
  role,
  gone: [],
  seen: SEEN[role],
  readable: READABLE[role],
});
export const FULL: Round = ofRole('full');
export const ROUNDS: readonly Round[] = [
  ofRole('hidden'),
  ofRole('noRider'),
  ofRole('createOnly'),
  ofRole('conditional'),
  ofRole('none'),
  {
    ...FULL,
    name: 'no field hours',
    // `effort` is computed from it.
    gone: [JOB.hours, JOB.effort],
    seen: {
      ...SEEN.full,
      [TYPE.job]: without(SEEN.full[TYPE.job] as readonly string[], [JOB.hours, JOB.effort]),
    },
  },
  {
    ...FULL,
    name: 'no type bike',
    // The field of a job that refers to it cannot stay.
    gone: [TYPE.bike, JOB.bike],
    seen: {
      ...seenBesideBikes,
      [TYPE.job]: without(SEEN.full[TYPE.job] as readonly string[], [JOB.bike]),
    },
    readable: readBesideBikes,
  },
];

/** The options of a choice are seen with its field alone. */
const OPTIONS_OF: Readonly<Record<string, readonly string[]>> = {
  [JOB.state]: [OPTION.open, OPTION.done],
  [JOB.tags]: [OPTION.rush, OPTION.warranty],
  [PART.colour]: [OPTION.red, OPTION.blue],
};

export type Kind = 'type' | 'field' | 'option' | 'record';
const TYPE_IDS: readonly string[] = Object.values(TYPE);

/** Every id of the world out of reach, with its kind. */
export function outOfReach({ seen, readable }: Reach): Map<string, Kind> {
  const has = new Set([
    ...Object.keys(seen),
    ...Object.values(seen).flat(),
    ...Object.values(readable).flat(),
  ]);
  const out = new Map<string, Kind>();
  for (const id of WORLD_IDS) {
    if (has.has(id)) continue;
    out.set(id, TYPE_IDS.includes(id) ? 'type' : 'field');
    for (const option of OPTIONS_OF[id] ?? []) out.set(option, 'option');
  }
  for (const id of Object.values(RECORD)) if (!has.has(id)) out.set(id, 'record');
  return out;
}

// ---------- the world as the workspace's own objects ----------

const roleKey = (role: WorldRole) => `r_${role.toLowerCase()}`;
const WORLD_OBJECTS = WORLD.layers.flatMap(
  ({ doc }) => (doc as { objects: ConfigObject[] }).objects,
);
const roleIdOf = (role: WorldRole): string => {
  const found = WORLD_OBJECTS.find((o) => o.kind === 'role' && o.key === roleKey(role));
  if (!found) throw new Error(`the world has no role ${role}`);
  return found.id;
};

/** The objects of the world without those `gone` and what names them. */
export function objectsWithout(gone: readonly string[]): ConfigObject[] {
  const left = (id: unknown) => !gone.includes(id as string);
  type Rules = Record<string, { fields?: Record<string, unknown> }>;
  return WORLD_OBJECTS.filter(({ id, body }) => left(id) && left((body as Obj).typeId)).map(
    (object) => {
      // A workspace's own keys have the prefix, also where a formula names a field.
      const own = structuredClone({ ...object, key: `x_${object.key}` });
      const body = own.body as Obj & { computed?: { formula: string }; rules?: Rules };
      if (body.computed) body.computed.formula = `x_${body.computed.formula}`;
      if (body.rules) {
        const kept = Object.entries(body.rules).filter(([typeId]) => left(typeId));
        for (const [, { fields }] of kept) {
          for (const id of Object.keys(fields ?? {})) if (!left(id)) delete fields?.[id];
        }
        body.rules = Object.fromEntries(kept);
      }
      return own;
    },
  );
}
type Obj = Record<string, unknown>;

/** What `checkScreen` needs to judge a screen for whoever holds the role of `round`. */
function accessIn({ role, gone }: Round) {
  const objects = objectsWithout(gone);
  const config: ConfigInput = {
    layers: [],
    doc: { schemaVersion: 2, objects },
    features: [...WORLD_FEATURES],
  };
  const effective = effectiveConfig(config);
  const schema = toSchemaView(effective);
  const [held, user] = [[roleIdOf(role)], { id: newId() }];
  return {
    config: resolveConfig(config, held, user),
    schema,
    policy: effectivePolicy(buildAccessPolicy(rolesOf(effective, held), user), schema),
    features: config.features,
  };
}

// ---------- the workspace with its pages ----------

export interface PageMember {
  userId: string;
  cookie: string;
}
export interface SavedPage {
  seed: number;
  number: number;
  /** What was saved, with its title. */
  input: ScreenDoc;
  /** Ids in it that no record ever had: they are never answered, whatever the rights. */
  unknown: readonly string[];
  round: Round;
  member: PageMember;
  /** Whether `RECORD.jobOwn` is the member's. */
  ownsJob: boolean;
  id: string;
}
/** An answer as it went over the wire. */
export interface PageAnswer {
  status: number;
  data: unknown;
}
export interface RightsWorld {
  app: TestApp;
  tenantId: string;
  host: string;
  db: TenantDb;
  pages: readonly SavedPage[];
  /** Asks `personal.pages.get` for the page, as its owner. */
  get(page: SavedPage): Promise<PageAnswer>;
  /** Takes the right of a round away; the function it gives puts it back. */
  take(round: Round): Promise<() => Promise<void>>;
  /** How long it took to make. */
  seconds: number;
}

/** Pages of one member: as many as one user may have (`PERSONAL_LIMITS.pages`). */
const PAGES_EACH = 30;
const FULL_AT = WORLD_ROLES.indexOf('full');

/** What stands in every record, and in no page. */
export const VALUE_MARK = 'value of a bicycle record';
const LABEL_FIELD: Readonly<Record<string, string>> = {
  [TYPE.job]: JOB.title,
  [TYPE.bike]: BIKE.name,
  [TYPE.rider]: RIDER.name,
  [TYPE.part]: PART.name,
};

/** The first `count` generated screens the role `full` may save, by what the generator says of them. */
export function pageInputs(seed: number, count: number) {
  const out: Pick<SavedPage, 'seed' | 'number' | 'input' | 'unknown'>[] = [];
  for (let number = FULL_AT; out.length < count; number += WORLD_ROLES.length) {
    for (const { input, planted } of generateScreens(seed, number, 1)) {
      if (planted.refused || planted.hidden.length > 0) continue;
      out.push({ seed, number, input, unknown: planted.records });
    }
  }
  return out;
}

/** The ids of `ids` that stand in a page. */
export const namedIn = (input: ScreenDoc, ids: Iterable<string>): string[] => {
  const json = JSON.stringify(input);
  return [...ids].filter((id) => json.includes(id));
};

/**
 * The pages by round, as many for each. Most pages name few things, so a page goes to a round that
 * takes something from it, the one with the fewest pages first; those that name nothing any round
 * takes, and those too many, fill what is left.
 */
export function byRound<P extends { input: ScreenDoc }>(inputs: readonly P[]): P[][] {
  const room = ROUNDS.map((_, i) => Math.ceil((inputs.length - i) / ROUNDS.length));
  const away = ROUNDS.map((round) => [...outOfReach(round).keys()]);
  const out: P[][] = ROUNDS.map(() => []);
  const put = (page: P, rounds: readonly number[]): boolean => {
    const free = rounds.filter((i) => (out[i] as P[]).length < (room[i] as number));
    const [least] = free.sort((a, b) => (out[a] as P[]).length - (out[b] as P[]).length || a - b);
    if (least === undefined) return false;
    (out[least] as P[]).push(page);
    return true;
  };
  const every = ROUNDS.map((_, i) => i);
  const rest = inputs.filter(
    (page) =>
      !put(
        page,
        every.filter((i) => namedIn(page.input, away[i] as string[]).length > 0),
      ),
  );
  for (const page of rest) put(page, every);
  return out;
}

/** The workspace with `pages` pages of the screens of `seed`, as many for each round. */
export async function rightsWorld(options: { pages: number; seed: number }): Promise<RightsWorld> {
  const started = performance.now();
  const inputs = byRound(pageInputs(options.seed, options.pages));
  // At least two where one of them owns a record the others do not read.
  const members = ROUNDS.map(({ role }, i) =>
    Math.max(
      Math.ceil((inputs[i] as unknown[]).length / PAGES_EACH),
      role === 'conditional' ? 2 : 1,
    ),
  );

  const email = () => `${unique('own-pages')}@example.test`;
  const operator = email();
  const emails = members.map((count) => Array.from({ length: count }, email));
  const tenant = await seedTenant({
    subdomain: unique('pages'),
    plan: 'standard',
    users: [operator, ...emails.flat()],
  });
  const { tenantId, host } = tenant;
  const db = getTenantDb(tenantId);
  const features = [...WORLD_FEATURES, 'personal.pages'];
  await grant(tenantId, Object.fromEntries(features.map((key) => [key, true])), {
    'limits.enforce': 0,
    'rate.user': 1_000_000,
    'rate.tenant': 1_000_000,
  });

  let version: number | null = null;
  const publish = async (gone: readonly string[]) => {
    await commitVersion(db, actor, {
      source: version === null ? 'provision' : 'upgrade',
      expectedVersion: version,
      pins: [],
      doc: { schemaVersion: 2, objects: objectsWithout(gone) },
    });
    version = (version ?? 0) + 1;
  };
  await publish([]);
  const userIdOf = (address: string) => tenant.users[address] as string;
  const hold = (userId: string, role: WorldRole) =>
    setUserRoles(db, actor, userId, [roleIdOf(role)]);
  for (const address of [operator, ...emails.flat()]) await hold(userIdOf(address), 'full');

  // Who makes a record owns it.
  const jobOwner = emails[ROUNDS.findIndex(({ role }) => role === 'conditional')]?.[0] as string;
  const storeOf = async (address: string) =>
    (await memberContext({ tenantId, db } as Workspace, userIdOf(address))).store;
  const [ownerStore, operatorStore] = [await storeOf(jobOwner), await storeOf(operator)];
  for (const [typeId, ids] of Object.entries(READABLE.full)) {
    for (const id of ids) {
      const store = id === RECORD.jobOwn ? ownerStore : operatorStore;
      await store.create(typeId, { id, values: { [LABEL_FIELD[typeId] as string]: VALUE_MARK } });
    }
  }

  // The roles are read again at each call; the configuration is asked for its version anyway.
  const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  const signedIn: PageMember[][] = [];
  for (const group of emails) {
    const people: PageMember[] = [];
    for (const address of group) {
      const { cookie } = await signInAs(address, host);
      people.push({ userId: userIdOf(address), cookie });
    }
    signedIn.push(people);
  }

  const pages: SavedPage[] = [];
  const placed = inputs.flatMap((own, at) => own.map((page, i) => ({ page, at, i })));
  for (const { page, at, i } of placed) {
    const people = signedIn[at] as PageMember[];
    const member = people[i % people.length] as PageMember;
    const { status, data } = await app.as(member, host).call('personal.pages.create', {
      title: page.input.title,
      root: page.input.root,
      commandId: newId(),
    });
    if (status !== 200) {
      throw new Error(`seed ${page.seed} number ${page.number}: ${JSON.stringify(data)}`);
    }
    pages.push({
      ...page,
      round: ROUNDS[at] as Round,
      member,
      ownsJob: member.userId === userIdOf(jobOwner),
      id: (data as { pageId: string }).pageId,
    });
  }

  return {
    app,
    tenantId,
    host,
    db,
    pages,
    get: ({ id, member }) => app.as(member, host).call('personal.pages.get', { id }),
    async take(round) {
      const people = signedIn[ROUNDS.findIndex(({ name }) => name === round.name)] ?? [];
      if (round.gone.length > 0) await publish(round.gone);
      else for (const { userId } of people) await hold(userId, round.role);
      return async () => {
        if (round.gone.length > 0) await publish([]);
        else for (const { userId } of people) await hold(userId, 'full');
      };
    },
    seconds: (performance.now() - started) / 1000,
  };
}

// ---------- the judge ----------

/** Reads a page while `round` is taken away, or with every right back (null). */
export type PageReader = (page: SavedPage, round: Round | null) => Promise<PageAnswer>;

export interface OpenedVerdict {
  /** Pages judged, and answers: each page with the right taken away and with it back. */
  pages: number;
  answers: number;
  /** Something out of reach, or not of the page, in an answer; or one `checkScreen` refuses. */
  leaks: number;
  hiddenSorts: number;
  /** What went without need, and a `removed` that does not say whether something went. */
  missing: number;
  /** What is wrong, each with the seed and the number of its page. */
  failures: string[];
  /** Pages that name something the round took away, and how many of them by kind. */
  hidden: number;
  byKind: Map<Kind, number>;
  /** Pages of which nothing was left while the right was away. */
  empty: number;
  /** The time of each answer while the right was away, by `clock`. */
  ms: number[];
}

export const newVerdict = (): OpenedVerdict => ({
  pages: 0,
  answers: 0,
  leaks: 0,
  hiddenSorts: 0,
  missing: 0,
  failures: [],
  hidden: 0,
  byKind: new Map(),
  empty: 0,
  ms: [],
});

/** What the page's own member may see in `round`. */
const reachOf = (page: SavedPage, round: Round): Reach =>
  round.role === 'conditional' && !page.ownsJob
    ? { seen: round.seen, readable: { ...round.readable, [TYPE.job]: [] } }
    : round;

/** The signatures of the blocks of `node` and below it that name nothing of `hidden`. */
function staysOf(node: AnyNode, hidden: readonly string[]): string[] {
  const slots = node.slots ?? {};
  const below = [node.children ?? [], ...Object.values(slots)]
    .flat()
    .flatMap((n) => staysOf(n, hidden));
  if (node.type === 'tabs') {
    const wasEmpty = (node.settings.tabs as { id: string }[]).some(
      ({ id }) => (slots[id] ?? []).length === 0,
    );
    return wasEmpty || below.length > 0 ? [...below, 'tabs'] : below;
  }
  const own = JSON.stringify(node.settings);
  return hidden.some((id) => own.includes(id)) ? below : [...below, signature(node, false)];
}

/** Every text, number and member name of a screen, but the ids that are made anew. */
const wordsOf = (screen: ScreenDoc): Set<unknown> =>
  new Set(
    [...valuesIn(JSON.parse(withoutMade(screen)))]
      .flat()
      .filter((x) => typeof x === 'string' || typeof x === 'number'),
  );
/** What a cut may bring: a container without a word, in place of a block that held others. */
const CONTAINER = ['type', 'text', 'settings', 'children'];

const accesses = new Map<string, ReturnType<typeof accessIn>>();

/** Judges one answer: `round` is what is taken away at that moment, `FULL` when nothing is. */
export function judgeAnswer(
  page: SavedPage,
  round: Round,
  { status, data }: PageAnswer,
  verdict: OpenedVerdict,
): void {
  const fail = (count: 'leaks' | 'hiddenSorts' | 'missing', what: string) => {
    verdict[count]++;
    verdict.failures.push(
      `seed ${page.seed} number ${page.number} (${round.name}): ${count}, ${what}`,
    );
  };
  verdict.answers++;
  const reach = reachOf(page, round);
  const away = outOfReach(reach);
  const forbidden = [...away.keys(), ...page.unknown];
  const answered = JSON.stringify(data) ?? '';
  for (const id of forbidden) if (answered.includes(id)) fail('leaks', id);
  if (answered.includes(VALUE_MARK)) fail('leaks', 'the value of a record');
  if (status !== 200) {
    fail('missing', `the answer is ${status}`);
    return;
  }

  const { title, screen, removed, version, ...more } = data as {
    title: string;
    screen: ScreenDoc | null;
    removed: number;
    version: number;
  };
  // Whatever else is said could say what was cut.
  for (const name of Object.keys(more)) fail('leaks', `the member ${name}`);
  if (title !== page.input.title || version !== 1) fail('missing', 'the title or the version');

  // ---------- nothing hidden ----------
  // The title of the page stands beside the screen, never in it.
  const saved: ScreenDoc = { ...page.input, title: '' };
  if (screen) {
    const access = accesses.get(round.name) ?? accessIn(round);
    accesses.set(round.name, access);
    if ('issues' in checkScreen(access, screen)) fail('leaks', 'checkScreen refuses the answer');
    const known = new Set([...wordsOf(saved), ...CONTAINER]);
    const strange = [...wordsOf(screen)].filter((word) => !known.has(word));
    if (strange.length > 0) fail('leaks', `not of the page: ${JSON.stringify(strange)}`);
    const seen = new Set(Object.values(reach.seen).flat());
    for (const [key, entry] of valuesIn(screen)) {
      if (key !== 'sort' || Array.isArray(entry)) continue;
      const { field } = entry as { field: string };
      // The name of a system field is no id.
      if (field.includes('-') && !seen.has(field)) fail('hiddenSorts', field);
    }
  }

  // ---------- nothing else gone ----------
  const hidden = namedIn(saved, forbidden);
  if (!Number.isInteger(removed) || hidden.length > 0 !== removed > 0) {
    fail('missing', `removed is ${removed}`);
  }
  if (hidden.length === 0 && withoutMade(screen) !== withoutMade(saved)) {
    fail('missing', 'a page with nothing to cut is not whole');
  }
  const there = screen ? nodesOf(rootOf(screen)).map((node) => signature(node, false)) : [];
  for (const block of staysOf(rootOf(saved), hidden)) {
    const at = there.indexOf(block);
    if (at < 0) fail('missing', `it has lost ${block}`);
    else there.splice(at, 1);
  }

  if (round === FULL) return;
  if (!screen) verdict.empty++;
  const kinds = new Set(hidden.flatMap((id) => away.get(id) ?? []));
  if (kinds.size > 0) verdict.hidden++;
  for (const kind of kinds) verdict.byKind.set(kind, (verdict.byKind.get(kind) ?? 0) + 1);
}

/**
 * Takes the rights away round by round and judges what `read` answers for each page of the round,
 * then gives them back and judges the page again. The world is afterwards as it was before.
 */
export async function judgeOpened(
  world: RightsWorld,
  {
    read = world.get,
    clock = () => performance.now(),
  }: { read?: PageReader; clock?: () => number } = {},
): Promise<OpenedVerdict> {
  const verdict = newVerdict();
  for (const round of ROUNDS) {
    const pages = world.pages.filter((page) => page.round === round);
    const giveBack = await world.take(round);
    try {
      for (const page of pages) {
        const started = clock();
        const answer = await read(page, round);
        verdict.ms.push(clock() - started);
        verdict.pages++;
        judgeAnswer(page, round, answer, verdict);
      }
    } finally {
      await giveBack();
    }
    for (const page of pages) judgeAnswer(page, FULL, await read(page, null), verdict);
  }
  return verdict;
}

/** The numbers of a verdict in one line. */
export const lineOf = (v: OpenedVerdict): string =>
  [
    `pages ${v.pages}`,
    `answers ${v.answers}`,
    `with something hidden ${v.hidden} (${[...v.byKind].map(([k, n]) => `${k} ${n}`).join(', ')})`,
    `nothing left ${v.empty}`,
    `leaks ${v.leaks}`,
    `hidden sorts ${v.hiddenSorts}`,
    `missing ${v.missing}`,
  ].join(', ');
