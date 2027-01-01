// `personalCaller` and `personalReader` (docs/design/part-47.md section 6, design D13): the first
// line of every procedure of the part, and the loader's. What the two answer over HTTP to everybody
// who may not is matrix.test.ts; here are the order of the refusals, what they read and say, and
// the contexts no request of the member's app has. Each context is one the request path made.
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { noGrants, type RequestContext, type TenantContext } from '../../src/middleware/context.ts';
import { errorResponse } from '../../src/middleware/errors.ts';
import { allowedParts } from '../../src/personal/caller.ts';
import { personalCaller, personalReader, personalSelf } from '../../src/personal/makers.ts';
import {
  PERSONAL_FIELDS,
  PERSONAL_OFF_FOR,
  PERSONAL_PAGES,
  PERSONAL_SHARE,
} from '../../src/personal/settings.ts';
import type { PortalContext } from '../../src/portal/context.ts';
import { usePersonalSwitch } from '../../src/testing.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { countStatements } from '../support/statements.ts';
import {
  ALL_ON,
  createPersonalWorld,
  KINDS,
  PARTS,
  type PersonalWorld,
  PREVIEWS,
  setPersonal,
} from './support.ts';

afterEach(() => {
  usePersonalSwitch(null);
  vi.restoreAllMocks();
});
afterAll(removeSupportStaff);

const CASE_MS = 60_000;
const NOTHING = { layout: false, fields: false, pages: false, share: 'off' };
const EVERYTHING = { layout: true, fields: true, pages: true, share: 'users_and_teams' };
const PERSONAL_FEATURES = PARTS.map((part) => `personal.${part}`);

let w: PersonalWorld;
/** A new context of the owner's for each use: a context keeps the settings it has read. */
let owner: TenantContext;
let support: TenantContext;
beforeAll(async () => {
  w = await createPersonalWorld();
  owner = await w.contextOf(w.owner);
  support = await w.contextOf(w.support);
}, 240_000);

/** `ctx` as another request would have it, with parts of it replaced. */
const like = (ctx: TenantContext, more: object = {}): TenantContext => ({ ...ctx, ...more });
const without = (ctx: TenantContext, ...keys: string[]): TenantContext =>
  like(ctx, { features: ctx.features.filter((key) => !keys.includes(key)) });
const previewing = (ctx: TenantContext, headers: Readonly<Record<string, string>>) =>
  like(ctx, { headers: new Headers({ ...Object.fromEntries(ctx.headers), ...headers }) });

/** What a call throws; a call that is served fails the test. */
const thrown = (call: Promise<unknown>): Promise<unknown> =>
  call.then(
    (who) => {
      throw new Error(`served: ${JSON.stringify(who)}`);
    },
    (error: unknown) => error,
  );
/** The refusal of a call as the body of its answer. */
const refusal = async (call: Promise<unknown>): Promise<unknown> => {
  const error = (await thrown(call)) as { toJSON?: () => unknown };
  if (typeof error.toJSON !== 'function') throw error;
  return JSON.parse(JSON.stringify(error.toJSON()));
};
/** The contract's plain error: code, status and message, nothing beside them. */
const plain = async (code: 'FORBIDDEN' | 'NOT_FOUND'): Promise<unknown> =>
  ((await errorResponse(code).json()) as { json: unknown }).json;
const ids = ({ tenantId, userId }: { tenantId: string; userId: string }) => ({ tenantId, userId });

/** Counts what `call` sends, refused or not. */
const statementsOf = (call: () => Promise<unknown>): Promise<number> =>
  countStatements(async () => {
    await call().catch(() => {});
  });

/** A tenant database whose reads fail with `error`. */
const failing = (error: unknown) => ({
  tenantId: owner.tenant.id,
  read: async () => {
    throw error;
  },
});

/** A visitor of the portal of the same workspace: configuration, policy and store are filled. */
const portalVisitor = (): PortalContext => {
  const { requestId, host, tenant, runtime, features, limits, db, config, schema, policy } = owner;
  return {
    ...{ requestId, host, tenant, runtime, features, limits, db, config, schema, policy },
    store: owner.store,
    configVersion: owner.configVersion,
    portalUser: {
      ...{ id: newId(), name: 'A visitor', email: 'visitor@example.test', status: 'active' },
      ...{ recordTypeId: null, recordId: null, roleIds: [], version: 1, sessionId: newId() },
      expiresAt: new Date(Date.now() + 60_000),
    } as PortalContext['portalUser'],
    link: null,
    subject: { kind: 'user', id: newId() },
    actor: { userId: null, staffId: null, requestId },
    usage: undefined,
  };
};

/** Every context that is not a signed-in member's. */
const strangers = (): Record<string, RequestContext> => {
  const apiKey = { id: newId(), tenantId: owner.tenant.id } as unknown as RequestContext['apiKey'];
  const visitor = portalVisitor() as unknown as RequestContext;
  return {
    'an API key': { ...owner, user: null, session: null, apiKey },
    'an API key beside a user': { ...owner, apiKey },
    'no tenant': { ...owner, tenant: null },
    'no user': { ...owner, user: null },
    'no session': { ...owner, session: null },
    'a visitor of the portal': visitor,
    'a visitor of the portal passed off as a user': {
      ...visitor,
      ...{ user: owner.user, session: owner.session, headers: owner.headers },
      ...{ grants: owner.grants, apiKey: null },
    },
  };
};

/**
 * The context of a procedure with `access: 'lazy'` before `buildAccess`: the access is not there
 * and every grant is false, so `previewOptions` answers null for every preview.
 */
const withoutAccess = (ctx: TenantContext): RequestContext => ({
  ...ctx,
  ...{ config: null, schema: null, policy: null, store: null, grants: noGrants() },
});

describe('personalCaller', () => {
  it('caller: the member of the session, for every part and kind', async () => {
    for (const part of PARTS) {
      for (const kind of KINDS) {
        const who = await personalCaller(like(owner), kind, part);
        expect(ids(who), `${kind} ${part}`).toEqual(ids(w.owner));
      }
    }
  });

  it('caller: a preview is refused first, then a change in a support session, then a part that is off', async () => {
    const [forbidden, notFound] = [await plain('FORBIDDEN'), await plain('NOT_FOUND')];
    const on = support;
    const off = without(support, 'personal.pages');
    const preview = PREVIEWS['read-only'] as Record<string, string>;
    expect(await refusal(personalCaller(previewing(off, preview), 'read', 'pages'))).toEqual(
      forbidden,
    );
    expect(await refusal(personalCaller(like(off), 'change', 'pages'))).toEqual(forbidden);
    expect(await refusal(personalCaller(like(off), 'read', 'pages'))).toEqual(notFound);
    expect(ids(await personalCaller(like(on), 'read', 'pages'))).toEqual(ids(w.owner));
    // The first two are decided before anything is read; the control reads the settings.
    const sent = (ctx: TenantContext, kind: 'read' | 'change') =>
      statementsOf(() => personalCaller(ctx, kind, 'pages'));
    expect(await sent(previewing(on, preview), 'read')).toBe(0);
    expect(await sent(like(on), 'change')).toBe(0);
    expect(await sent(like(on), 'read')).toBeGreaterThan(0);
  });

  it('caller: every preview is refused, a live one and one as roles too', async () => {
    const forbidden = await plain('FORBIDDEN');
    for (const [name, headers] of Object.entries(PREVIEWS)) {
      for (const kind of KINDS) {
        const ctx = await w.contextOf(w.owner, headers);
        expect(await refusal(personalCaller(ctx, kind, 'layout')), `${name} ${kind}`).toEqual(
          forbidden,
        );
      }
    }
  });

  it('caller: the preview header of somebody without a preview grant is no preview', async () => {
    const { userId, session } = w.a.members.viewer;
    const viewer = { ...w.owner, userId, cookie: session.cookie };
    for (const [name, headers] of Object.entries(PREVIEWS)) {
      const ctx = await w.contextOf(viewer, headers);
      for (const kind of KINDS) {
        expect(ids(await personalCaller(ctx, kind, 'layout')), name).toEqual(ids(viewer));
      }
    }
  });

  it('caller: whoever is no signed-in member is refused, an API key and a visitor of the portal too', async () => {
    const forbidden = await plain('FORBIDDEN');
    for (const [name, ctx] of Object.entries(strangers())) {
      for (const kind of KINDS) {
        expect(await refusal(personalCaller(ctx, kind, 'fields')), name).toEqual(forbidden);
      }
    }
  });

  it('caller: a context whose access was not built is never served, since a preview cannot be told there', async () => {
    for (const headers of [{}, ...Object.values(PREVIEWS)]) {
      const ctx = withoutAccess(previewing(owner, headers));
      for (const kind of KINDS) {
        const error = await thrown(personalCaller(ctx, kind, 'layout'));
        expect((error as Error).message).toContain('without a tenant, member, session or access');
      }
    }
  });

  it('caller: with the four features off nothing is read, not the settings and not the switch', async () => {
    const notFound = await plain('NOT_FOUND');
    const read = vi.fn(async () => ({}));
    const off = () => without(owner, ...PERSONAL_FEATURES);
    for (const part of PARTS) {
      for (const kind of KINDS) {
        expect(await statementsOf(() => personalCaller(off(), kind, part))).toBe(0);
        const ctx = like(off(), { db: { tenantId: owner.tenant.id, read } });
        expect(await refusal(personalCaller(ctx, kind, part))).toEqual(notFound);
      }
    }
    expect(read).not.toHaveBeenCalled();
    expect(await statementsOf(() => personalCaller(like(owner), 'read', 'layout'))).toBeGreaterThan(
      0,
    );
  });

  it('caller: a feature opens its own part and no other', async () => {
    const notFound = await plain('NOT_FOUND');
    for (const [i, only] of PARTS.entries()) {
      const others = PERSONAL_FEATURES.filter((_, j) => j !== i);
      expect(await allowedParts(without(owner, ...others)), only).toEqual({
        ...NOTHING,
        [only]: EVERYTHING[only],
      });
      const ctx = without(owner, ...others);
      for (const part of PARTS) {
        const call = personalCaller(ctx, 'change', part);
        if (part === only) expect(ids(await call)).toEqual(ids(w.owner));
        else expect(await refusal(call), `${only}: ${part}`).toEqual(notFound);
      }
    }
  });

  it('caller: settings that cannot be read are thrown, never taken for allowed', async () => {
    const error = new Error('the connection was lost');
    for (const kind of KINDS) {
      const ctx = like(owner, { db: failing(error) });
      expect(await thrown(personalCaller(ctx, kind, 'layout'))).toBe(error);
    }
  });

  it('caller: the staff member of a support session is never the user', async () => {
    const { staffId } = support.actor;
    expect(staffId).toEqual(expect.any(String));
    expect(support.session.supportStaffId).toBe(staffId);
    const who = await personalCaller(like(support), 'read', 'fields');
    expect(ids(who)).toEqual(ids(w.owner));
    expect(JSON.stringify(who)).not.toContain(staffId);
    // Either of the two marks alone is a support session: a change is refused.
    const { session, actor } = support;
    for (const more of [
      { session: { ...session, supportStaffId: null } },
      { actor: { ...actor, staffId: null } },
    ]) {
      const call = personalCaller(like(support, more), 'change', 'fields');
      expect(await refusal(call)).toEqual(await plain('FORBIDDEN'));
    }
  });

  it('caller: a member in off_for is refused in whatever letters either id is written', async () => {
    const { db } = w.a;
    const notFound = await plain('NOT_FOUND');
    const { userId } = w.owner;
    const upper = userId.toUpperCase();
    // Every second letter, not every second place: an id may have its letters at even places alone,
    // and would then stay as it is.
    let letters = 0;
    const mixed = userId.replace(/[a-f]/g, (c) => {
      letters += 1;
      return letters % 2 === 0 ? c.toUpperCase() : c;
    });
    expect(new Set([userId, upper, mixed]).size).toBe(3);
    try {
      for (const stored of [userId, upper, mixed]) {
        await setPersonal(db, PERSONAL_OFF_FOR, [newId(), stored, newId()]);
        for (const id of [userId, upper]) {
          const ctx = like(owner, { user: { ...owner.user, id } });
          expect(await allowedParts(ctx), `${stored} ${id}`).toEqual(NOTHING);
          for (const part of PARTS) {
            expect(await refusal(personalCaller(ctx, 'read', part))).toEqual(notFound);
          }
        }
        const other = await w.contextOf(w.colleague);
        expect(await allowedParts(other)).toEqual(EVERYTHING);
      }
    } finally {
      await setPersonal(db, PERSONAL_OFF_FOR, []);
    }
    expect(await allowedParts(like(owner))).toEqual(EVERYTHING);
  });

  it(
    'caller: whom one may show a page to is what the workspace chose, and off when the stop says so',
    async () => {
      try {
        for (const mode of ['off', 'users', 'users_and_teams']) {
          await setPersonal(w.a.db, PERSONAL_SHARE, mode);
          expect(await allowedParts(like(owner))).toEqual({ ...EVERYTHING, share: mode });
        }
        usePersonalSwitch({ ...ALL_ON, share: false });
        expect(await allowedParts(like(owner))).toEqual({ ...EVERYTHING, share: 'off' });
      } finally {
        await setPersonal(w.a.db, PERSONAL_SHARE, 'users_and_teams');
      }
    },
    CASE_MS,
  );
});

describe('personalSelf', () => {
  it('personalSelf: the signed-in member, whatever parts are on; nobody for a stranger, a preview or support', () => {
    const off = without(owner, ...PERSONAL_FEATURES);
    for (const ctx of [like(owner), off]) {
      expect(ids(personalSelf(ctx) as never)).toEqual(ids(w.owner));
    }
    for (const [name, ctx] of Object.entries(strangers())) {
      expect(personalSelf(ctx), name).toBeNull();
    }
    for (const [name, headers] of Object.entries(PREVIEWS)) {
      expect(personalSelf(previewing(owner, headers)), name).toBeNull();
    }
    expect(personalSelf(like(support))).toBeNull();
  });
});

describe('personalReader', () => {
  it('reader: the member and what is on, asked once', async () => {
    const found = await personalReader(like(owner));
    expect(found && ids(found.who)).toEqual(ids(w.owner));
    expect(found?.can).toEqual(EVERYTHING);
    try {
      await setPersonal(w.a.db, PERSONAL_FIELDS, false);
      usePersonalSwitch({ ...ALL_ON, layout: false });
      const some = await personalReader(without(owner, 'personal.share'));
      expect(some?.can).toEqual({ ...NOTHING, pages: true });
      await setPersonal(w.a.db, PERSONAL_PAGES, false);
      expect(await personalReader(without(owner, 'personal.share'))).toBeNull();
    } finally {
      await setPersonal(w.a.db, PERSONAL_FIELDS, true);
      await setPersonal(w.a.db, PERSONAL_PAGES, true);
    }
  });

  it('reader: in a support session the member whose app it is, never the staff member', async () => {
    const found = await personalReader(like(support));
    expect(found && ids(found.who)).toEqual(ids(w.owner));
    expect(found?.can).toEqual(EVERYTHING);
  });

  it('reader: null for every preview, before anything is read', async () => {
    for (const [name, headers] of Object.entries(PREVIEWS)) {
      const ctx = await w.contextOf(w.owner, headers);
      let found: unknown;
      const sent = await countStatements(async () => {
        found = await personalReader(ctx);
      });
      expect([found, sent], name).toEqual([null, 0]);
    }
  });

  it('reader: null for a visitor of the portal, whose context is filled like a member’s, and for whoever else is no member', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const visitor = portalVisitor();
    expect([visitor.config, visitor.policy, visitor.store]).not.toContain(null);
    for (const [name, ctx] of Object.entries(strangers())) {
      expect(await personalReader(ctx), name).toBeNull();
    }
    // They are no failures.
    expect(error).not.toHaveBeenCalled();
  });

  it('reader: null for a member in off_for, with everything stopped, and without the features, then with no statement', async () => {
    try {
      await setPersonal(w.a.db, PERSONAL_OFF_FOR, [w.owner.userId.toUpperCase()]);
      expect(await personalReader(like(owner))).toBeNull();
      const other = await personalReader(await w.contextOf(w.colleague));
      expect(other && ids(other.who)).toEqual(ids(w.colleague));
    } finally {
      await setPersonal(w.a.db, PERSONAL_OFF_FOR, []);
    }
    usePersonalSwitch({ layout: false, fields: false, pages: false, share: false });
    expect(await personalReader(like(owner))).toBeNull();
    usePersonalSwitch(null);
    const off = without(owner, ...PERSONAL_FEATURES);
    expect(await personalReader(off)).toBeNull();
    expect(await statementsOf(() => personalReader(off))).toBe(0);
  });

  it('reader: a read that fails answers null and logs the tenant and the name of the error, nothing else', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const lost = new TypeError(`the value of ${w.owner.userId} was lost`);
    for (const [cause, name] of [
      [lost, 'TypeError'],
      ['a text that was thrown', 'unknown'],
      [null, 'unknown'],
    ]) {
      expect(await personalReader(like(owner, { db: failing(cause) }))).toBeNull();
      expect(error.mock.calls).toEqual([
        ['personal.reader_failed', { tenantId: owner.tenant.id, error: name }],
      ]);
      error.mockClear();
    }
  });

  it('reader: null for a context whose access was not built, and it is logged as a failure', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const headers of Object.values(PREVIEWS)) {
      expect(await personalReader(withoutAccess(previewing(owner, headers)))).toBeNull();
    }
    expect(error).toHaveBeenCalledTimes(Object.keys(PREVIEWS).length);
    expect(error.mock.calls[0]?.[0]).toBe('personal.reader_failed');
  });

  it('reader: it never throws, also for a context that is broken', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { tenant, user } = owner;
    for (const more of [
      { user: { ...user, id: 'nobody' } },
      { tenant: { ...tenant, id: 'nowhere' } },
      { headers: undefined },
      { features: undefined },
    ]) {
      expect(await personalReader(like(owner, more))).toBeNull();
    }
    expect(error).toHaveBeenCalledTimes(4);
  });
});
