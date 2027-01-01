// The world of the attack from the next desk (docs/design/part-47.md section 9, rows 1, 2, 11 and
// 16): a workspace with two members of the same role, a support session of the first, a workspace
// of somebody else, and an app that serves the real procedures. One procedure of the app is
// replaced by a probe whose first line is `personalCaller`, so that the caller itself is asked over
// HTTP with real sessions and headers, and tests of the makers get a context the request path made.
import { ERRORS } from '@erp/api-contract';
import {
  type FeatureKey,
  PERSONAL_LISTS,
  type PersonalLayout,
  type ResolvedConfig,
} from '@erp/config';
import {
  commitChange,
  markPersonal,
  ownRows,
  type PersonalPart,
  type PersonalUser,
  personalUser,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { os } from '@orpc/server';
import {
  PREVIEW_HEADER,
  PREVIEW_ROLES_HEADER,
  PREVIEW_VALUES,
  ROLE_PREVIEW_FEATURE,
} from '../../src/context.ts';
import type { RequestContext, TenantContext } from '../../src/middleware/context.ts';
import type { PersonalCallKind, PersonalCallPart } from '../../src/personal/caller.ts';
import { dropLayouts, writeLayout } from '../../src/personal/layouts.ts';
import { personalCaller } from '../../src/personal/makers.ts';
import { PERSONAL_MODULE, PERSONAL_SHARE } from '../../src/personal/settings.ts';
import type { PersonalSwitch } from '../../src/personal/switch.ts';
import { procedures } from '../../src/procedures/index.ts';
import { readTenantValues, setTenantValue } from '../../src/settings-module/store.ts';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';

export const PARTS: readonly PersonalCallPart[] = ['layout', 'fields', 'pages', 'share'];
export const KINDS: readonly PersonalCallKind[] = ['read', 'change'];
export const ALL_ON: PersonalSwitch = { layout: true, fields: true, pages: true, share: true };

const actor = { userId: null, staffId: null, requestId: 'personal-tests' };

/** Somebody signed in on a workspace. */
export interface Person {
  tenantId: string;
  userId: string;
  host: string;
  cookie: string;
}
/** An answer as it went over the wire: a refusal's `data` is the whole error body. */
export interface WireAnswer {
  status: number;
  data: unknown;
}
export interface PersonalWorld {
  a: Workspace;
  /** Whose things are attacked: a member with every grant. */
  owner: Person;
  /** The next desk: the same workspace and the same role. */
  colleague: Person;
  /** A support session that acts as the owner. */
  support: Person;
  /** A member of another workspace on the same template, with the same role there. */
  stranger: Person;
  /** Calls a procedure of the tenant API by its dotted name. */
  call(
    who: Person,
    procedure: string,
    input?: unknown,
    headers?: Readonly<Record<string, string>>,
  ): Promise<WireAnswer>;
  /** The context the request path makes for a call of `who`. */
  contextOf(who: Person, headers?: Readonly<Record<string, string>>): Promise<TenantContext>;
}

/** The three previews a holder of a `config.*` grant can ask for. */
export const PREVIEWS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'read-only': { [PREVIEW_HEADER]: PREVIEW_VALUES.readOnly },
  live: { [PREVIEW_HEADER]: PREVIEW_VALUES.live },
  'as roles': {
    [PREVIEW_HEADER]: PREVIEW_VALUES.live,
    [PREVIEW_ROLES_HEADER]: ROLE_IDS.viewer,
  },
};

/** The procedure the probe stands in for: every member may call it, and no test here needs it. */
export const PROBE = 'me.get';

/** What the probe is asked; `userId` is a user the request names, which must never matter. */
export interface ProbeInput {
  kind: PersonalCallKind;
  part: PersonalCallPart;
  userId: string;
}
/** What the probe answers: whose rows it touched, and the marks it found there. */
export interface ProbeAnswer {
  tenantId: string;
  userId: string;
  marks: Marks | null;
}
export type Marks = { layout: boolean; pages: boolean };

/** The marks of a user's row of `tenant.personal_users`, or null without one. */
export async function marksOf(db: TenantDb, userId: string): Promise<Marks | null> {
  const own = ownRows('personal_users', personalUser(db.tenantId, userId));
  const [row] = await db.read((tx) =>
    tx.query<Marks>(
      `select has_layout as layout, has_pages as pages from tenant.personal_users where ${own.text}`,
      [...own.params],
    ),
  );
  return row ? { layout: row.layout, pages: row.pages } : null;
}

/** A change of what a user made for themselves, with the row and the event the product writes. */
export function ownChange<T>(
  db: TenantDb,
  userId: string,
  apply: (tx: TenantWriteTx, who: PersonalUser) => Promise<T>,
): Promise<T> {
  const who = personalUser(db.tenantId, userId);
  return commitChange(db, {
    actor,
    action: 'personal.changed',
    object: { kind: 'personal', id: who.userId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => apply(tx, who),
    audit: () => ({}),
    events: () => [{ topic: 'personal.changed', payload: { userId: who.userId } }],
  });
}

/** Marks parts of a user as there or not, as a change of the part would. */
export const mark = (
  db: TenantDb,
  userId: string,
  marks: Partial<Record<PersonalPart, boolean>>,
): Promise<void> =>
  ownChange(db, userId, async (tx, who) => {
    for (const part of ['layout', 'fields', 'pages'] as const) {
      const on = marks[part];
      if (on !== undefined) await markPersonal(tx, who, part, on);
    }
  });

/** Stores a layout of a user as it is, whatever it says, or with null removes that of the target. */
export const setLayout = (
  db: TenantDb,
  userId: string,
  target: string | null,
  layout: PersonalLayout | null,
): Promise<void> =>
  ownChange(db, userId, async (tx, who) => {
    if (layout === null || target === null) await dropLayouts(tx, who, target);
    else await writeLayout(tx, who, target, layout);
  });

/** What a user's row of `tenant.personal_layouts` holds. */
export interface LayoutRow {
  layout: PersonalLayout;
  previous: PersonalLayout | null;
  version: number;
}
/** A user's rows of `tenant.personal_layouts` by target. */
export async function layoutRows(
  db: TenantDb,
  userId: string,
): Promise<Readonly<Record<string, LayoutRow>>> {
  const own = ownRows('personal_layouts', personalUser(db.tenantId, userId));
  const rows = await db.read((tx) =>
    tx.query<LayoutRow & { target: string }>(
      `select target, layout, previous, version from tenant.personal_layouts where ${own.text}`,
      [...own.params],
    ),
  );
  return Object.fromEntries(rows.map(({ target, ...row }) => [target, row]));
}

/** A list of columns of a page: its key in a layout and the ids in it. */
export interface PageList {
  page: string;
  key: string;
  ids: string[];
}
/** Of each page of an app that has one, the first list with three or more columns. */
export function columnListsOf({ pages }: ResolvedConfig): PageList[] {
  return pages.flatMap(({ id, root }) => {
    const nodes = [root];
    for (const node of nodes) {
      const ids = node.type === 'list' ? PERSONAL_LISTS.list?.read(node.settings)?.[0] : undefined;
      if (ids && ids.length >= 3) return [{ page: id, key: `${node.id}#columns`, ids }];
      nodes.push(...(node.children ?? []), ...Object.values(node.slots ?? {}).flat());
    }
    return [];
  });
}

/** Sets a setting of the module `personal` for a workspace, whatever stands there. */
export async function setPersonal(db: TenantDb, key: string, value: unknown): Promise<void> {
  const rows = await readTenantValues(db, PERSONAL_MODULE);
  const expectedVersion = rows.find((row) => row.key === key)?.version ?? null;
  await setTenantValue(db, actor, { module: PERSONAL_MODULE, key, value, expectedVersion });
}

/**
 * The world, with the four features of the part on, sharing allowed in both workspaces and
 * `features` beside them. Each call makes workspaces of its own. A test file that calls it has
 * `afterAll(removeSupportStaff)` at its top level.
 */
export async function createPersonalWorld(
  features: readonly FeatureKey[] = [],
): Promise<PersonalWorld> {
  let seen: RequestContext | undefined;
  const probe = os
    .$context<RequestContext>()
    .errors(ERRORS)
    .handler(async ({ input, context }): Promise<ProbeAnswer | null> => {
      seen = context;
      if (input === undefined) return null;
      const { kind, part } = input as ProbeInput;
      const who = await personalCaller(context, kind, part);
      const db = context.db as TenantDb;
      if (kind === 'change') await mark(db, who.userId, { pages: true });
      return { ...who, marks: await marksOf(db, who.userId) };
    });
  const [a, b] = [await crmWorkspace(), await crmWorkspace()];
  for (const { db, tenantId, mover } of [a, b]) {
    const on = ['personal.layout', 'personal.fields', 'personal.pages', 'personal.share'];
    const keys = [...on, ROLE_PREVIEW_FEATURE, ...features];
    await overrideFeatures(tenantId, Object.fromEntries(keys.map((key) => [key, true])));
    await setPersonal(db, PERSONAL_SHARE, 'users_and_teams');
    await setUserRoles(db, actor, mover.userId, [ROLE_IDS.admin]);
  }
  const app = testApp({
    // The state of a tenant is read once; roles are read at each request.
    now: () => 0,
    roles: createRoleCache({ ttlMs: 0 }),
    router: { ...procedures, me: { ...procedures.me, get: probe } } as never,
  });
  const person = (w: Workspace, userId: string, cookie: string): Person => ({
    tenantId: w.tenantId,
    userId,
    host: w.host,
    cookie,
  });
  const call: PersonalWorld['call'] = async (who, procedure, input, headers = {}) => {
    const res = await app.fetch(
      new Request(`https://${who.host}/api/rpc/${procedure.replaceAll('.', '/')}`, {
        method: 'POST',
        headers: {
          origin: `https://${who.host}`,
          'content-type': 'application/json',
          cookie: who.cookie,
          ...headers,
        },
        body: JSON.stringify({ json: input }),
      }),
    );
    const { json } = JSON.parse(await res.text()) as { json?: unknown };
    return { status: res.status, data: json };
  };
  const { admin } = a.members;
  const support = await supportSession(app, admin.userId, a);
  return {
    a,
    owner: person(a, admin.userId, admin.session.cookie),
    colleague: person(a, a.mover.userId, a.mover.session.cookie),
    support: person(a, admin.userId, support.cookie),
    stranger: person(b, b.members.admin.userId, b.members.admin.session.cookie),
    call,
    async contextOf(who, headers) {
      seen = undefined;
      const res = await call(who, PROBE, undefined, headers);
      if (seen === undefined) throw new Error(`no context: the call answered ${res.status}`);
      return seen as TenantContext;
    },
  };
}
