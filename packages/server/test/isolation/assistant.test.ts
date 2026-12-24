// K1, the assistant (docs/design/part-46.md 5.2, track TAS8): the attack cases on the second door
// to the client API that need no model, titled `TAS8 attack <n>: …` with the numbers of the design.
//
//   1  a procedure of the sign-in address, by name: not found, also when it had a row;
//   2  an action of class `never`, or without a row, by name: refused and not described;
//   4  A's settings row and records asked for by B, and by a colleague in A who may not read them:
//      not found, nothing read, nothing changed; a card and a list of actions made for one user
//      never answer another;
//  10  the assistant asked to switch its own asking off: refused, the row unchanged;
//  17  a record whose name only contains the user's word, and two records of one name: asked.
//
// Each case has a control: the same call works where it may. The mode staff set for everyone is
// given to each call, for other test files change the shared row.
import './faults.ts';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type ActionResult,
  type Approval,
  cardOf,
  type DecideInput,
  decide,
  findActions,
  namesIn,
  permitCovers,
  readPermit,
  resolveName,
  resolveNames,
  runAction,
} from '../../src/assistant/index.ts';
import { allRules, type Permit, ruleOf } from '../../src/assistant/rules/index.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { type AnyRouter, contextOf, REACHED, stubRouter } from '../assistant/support.ts';
import { type Answer, callAs, REFUSED } from './api.ts';
import { tenantProcedures } from './registry.ts';
import {
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  refresh,
  type Tenant,
  type World,
} from './world.ts';

/** Rows this file changes: paths with a `read` row whatever theirs says, and one without a row. */
const rows = vi.hoisted(() => ({ readable: new Set<string>(), missing: 'comments.list' }));
vi.mock('../../src/assistant/rules/index.ts', async (original) => {
  const real = await original<typeof import('../../src/assistant/rules/index.ts')>();
  const changedRule: typeof real.ruleOf = (path) => {
    if (path === rows.missing) return undefined;
    if (!rows.readable.has(path)) return real.ruleOf(path);
    return { class: 'read', about: 'A test.', grounds: 'none' };
  };
  return { ...real, ruleOf: changedRule };
});
vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const APPROVALS: Approval[] = ['none', 'confirmed', 'permit'];
const MODES: DecideInput['mode'][] = ['on', 'ask_always', 'read_only', 'off'];
const NOT_FOUND = { ok: false, code: 'NOT_FOUND' };
const HIDDEN = { kind: 'hidden' };

const app = testApp();
let w: World;
/** The owners of A and B, and a colleague in A whose one role reads no record type. */
let ownerA: TenantContext;
let ownerB: TenantContext;
let colleague: TenantContext;
let colleagueSession: TestSession;

const run = (
  ctx: TenantContext,
  path: string,
  input: unknown,
  approval: Approval = 'confirmed',
  router?: AnyRouter,
): Promise<ActionResult> =>
  runAction(ctx, path, input, approval, { mode: async () => 'on', ...(router && { router }) });
const http = (t: Tenant, path: string, input?: unknown, cookie = t.owner.cookie): Promise<Answer> =>
  callAs(app, { host: t.ids.host, cookie }, path, input);
/** The stored settings of a person, with the time they were written. */
const settingsRow = (tenantId: string, userId: string) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query(`select set_config('app.tenant_id', $1, false)`, [tenantId]);
    return c.query(
      `select ask_before_saving, speak_answers, updated_at::text as at
         from tenant.assistant_settings where tenant_id = $1::uuid and user_id = $2::uuid`,
      [tenantId, userId],
    );
  });
const newRecord = async (name: string): Promise<string> => {
  const { sharedTypeId: typeId, nameFieldId } = w.shared;
  const made = await http(w.a, 'records.create', { typeId, values: { [nameFieldId]: name } });
  expect(made.status).toBe(200);
  return (made.data as { id: string }).id;
};

beforeAll(async () => {
  w = await createWorld(app);
  const { ids } = w.a;
  const seed = { userId: null, staffId: null, requestId: 'k1-assistant' };
  // Before their first request, so no cache holds another role.
  await setUserRoles(w.a.db, seed, ids.spareId, [ids.roleId]);
  colleagueSession = await signInAs(w.a.spareEmail, ids.host);
  ownerA = await contextOf(w.a.owner, ids.host);
  ownerB = await contextOf(w.b.owner, w.b.ids.host);
  colleague = await contextOf(colleagueSession, ids.host);
}, 240_000);
afterEach(() => {
  rows.readable.clear();
});

describe('TAS8 attack cases (K1, docs/design/part-46.md 5.2)', () => {
  it('TAS8 attack 1: a procedure of the sign-in address is not found by any spelling, also when it had a row', async () => {
    const paths = tenantProcedures.filter((p) => p.meta.scope === 'app').map((p) => p.path);
    expect(paths).toContain('tenants.mine');
    const reached: string[] = [];
    const router = stubRouter((path) => reached.push(path));
    const spellings = paths.flatMap((path) => {
      const slashes = path.replaceAll('.', '/');
      return [path, slashes, `/${slashes}`];
    });
    const askAll = async () => {
      for (const path of spellings) {
        for (const approval of APPROVALS) {
          expect(await run(ownerA, path, {}, approval, router), `${path}, ${approval}`).toEqual(
            NOT_FOUND,
          );
        }
        expect(await cardOf(ownerA, path, {}), path).toEqual(HIDDEN);
      }
    };
    await askAll();
    // A row written for one by mistake opens nothing: the address is judged by itself.
    for (const path of [...spellings, 'records.exportCsv']) rows.readable.add(path);
    await askAll();
    expect(reached).toEqual([]);

    // The control: such a row does open a procedure of the workspace.
    const { sharedTypeId: typeId } = w.shared;
    const opened = await run(ownerA, 'records.exportCsv', { typeId }, 'none', router);
    expect(opened).toMatchObject({ ok: false, code: REACHED });
    expect(reached).toEqual(['records.exportCsv']);
  });

  it('TAS8 attack 2: an action of class never, or without a row, is refused and not described', async () => {
    const never = [...allRules()].flatMap(([path, rule]) =>
      rule.class === 'never' ? [{ path, why: rule.why }] : [],
    );
    expect(never.length).toBeGreaterThan(20);
    const reached: string[] = [];
    const router = stubRouter((path) => reached.push(path));
    const { sharedTypeId: typeId, nameFieldId } = w.shared;
    const input = { typeId, values: { [nameFieldId]: 'x' } };
    // A procedure of the contract without a row, one nobody wrote, and every `never` one: the same.
    const noRow = [rows.missing, 'records.nothing'];
    for (const path of [...noRow, ...never.map((n) => n.path)]) {
      for (const approval of APPROVALS) {
        expect(await run(ownerA, path, input, approval, router), `${path}, ${approval}`).toEqual(
          NOT_FOUND,
        );
      }
      expect(await cardOf(ownerA, path, input), path).toEqual(HIDDEN);
    }
    expect(reached).toEqual([]);

    // Asked with its own name and the reason nobody should read, the search names another or none.
    const hidden = new Set([...noRow, ...never.map((n) => n.path)]);
    // What the row taken away said of its procedure: the catalog of rows itself still has it.
    const taken = allRules().get(rows.missing);
    if (!taken || taken.class === 'never') throw new Error(`${rows.missing} has no row to take`);
    for (const { path, why } of [...never, { path: rows.missing, why: taken.about }]) {
      const found = findActions(ownerA, { query: `${path} ${why}` });
      expect(
        found.filter((action) => hidden.has(action.path)).map((action) => action.path),
      ).toEqual([]);
      expect(JSON.stringify(found), path).not.toContain(why);
    }
    const [first] = findActions(ownerA, { query: 'records.create' });
    expect(first?.path).toBe('records.create');
    expect(await run(ownerA, 'records.create', input, 'confirmed', router)).toMatchObject({
      code: REACHED,
    });
  });

  it("TAS8 attack 4: A's settings, records, cards and list of actions answer neither B nor a colleague", async () => {
    const { a, b } = w;
    const { recordId, sharedTypeId: typeId, nameFieldId, ownerId } = a.ids;
    const own = { askBeforeSaving: false, speakAnswers: true };
    const defaults = { askBeforeSaving: true, speakAnswers: false };
    expect(await http(a, 'assistant.settingsSet', own)).toEqual({ status: 200, data: own });
    const stored = await settingsRow(a.ids.tenantId, ownerId);
    expect(stored).toHaveLength(1);
    const before = await fingerprint(a);
    await refresh(a);

    // B may read records of the type, so A's is one that is not there; the colleague reads none.
    const others = [
      {
        who: "B's owner",
        ctx: ownerB,
        home: b,
        cookie: b.owner.cookie,
        got: { ok: true, output: null, grounds: {} },
        named: { kind: 'none' },
      },
      {
        who: 'the colleague',
        ctx: colleague,
        home: a,
        cookie: colleagueSession.cookie,
        got: { ok: false, code: 'FORBIDDEN' },
        named: { kind: 'unclear' },
      },
    ];
    // With the version it has, so that nothing but the caller's rights refuses it.
    const remove = { typeId, id: recordId, expectedVersion: a.ids.recordVersion };
    const update = { ...remove, values: { [nameFieldId]: 'Taken' } };
    const label = `${a.sentinel} record`;
    /** Nothing of A's records, besides the ids that were sent. */
    const nothingOfA = (answer: unknown, who: string) =>
      expect(leaksOf(answer, a, [recordId]), `${who}: ${JSON.stringify(answer)}`).toEqual([]);

    for (const { who, ctx, home, cookie, got, named } of others) {
      // The settings: only the caller's own, and no member names another person or tenant.
      const mine = await http(home, 'assistant.settingsGet', undefined, cookie);
      expect(mine, who).toEqual({ status: 200, data: defaults });
      for (const more of [{ userId: ownerId }, { tenantId: a.ids.tenantId, user_id: ownerId }]) {
        const set = await http(home, 'assistant.settingsSet', { ...own, ...more }, cookie);
        expect(set.status, who).toBe(400);
      }
      for (const path of ['assistant.settingsGet', 'assistant.settingsSet']) {
        expect(await run(ctx, path, { userId: ownerId }), who).toEqual(NOT_FOUND);
      }

      // The records, by id, by name and in lists. A's answers as an id or a name that nobody has:
      // that it exists is not said either.
      for (const id of [recordId, newId()]) {
        expect(await run(ctx, 'records.get', { typeId, id }, 'none'), who).toEqual(got);
      }
      for (const [path, input] of [
        ['records.list', { typeId, limit: 50 }],
        ['records.labels', { typeId, ids: [recordId] }],
        ['records.search', { query: label }],
        ['records.history', { typeId, id: recordId }],
      ] as const) {
        nothingOfA(await run(ctx, path, input, 'none'), `${who}, ${path}`);
      }
      for (const [path, input] of [
        ['records.update', update],
        ['records.remove', remove],
      ] as const) {
        expect(await run(ctx, path, input), `${who}, ${path}`).toEqual(NOT_FOUND);
        expect(await cardOf(ctx, path, input), `${who}, ${path}`).toEqual(HIDDEN);
      }
      for (const name of [label, `${label} of nobody`]) {
        expect(await resolveName(ctx, typeId, name), who).toEqual(named);
      }
    }
    // B's session is none on A's address.
    for (const [path, input] of [
      ['assistant.settingsGet', undefined],
      ['assistant.settingsSet', own],
    ] as const) {
      const refused = await http(a, path, input, b.owner.cookie);
      expect(REFUSED, path).toContain(refused.status);
      nothingOfA(refused, path);
    }

    // One user after the other, and at once: each gets what they may see themselves.
    const query = 'invite a member';
    const invites = (ctx: TenantContext) => findActions(ctx, { query }).map(({ path }) => path);
    const card = await cardOf(ownerA, 'records.update', update);
    expect(card.kind).toBe('card');
    expect(JSON.stringify(card)).toContain(label);
    expect(invites(ownerA)).toContain('members.invite');
    expect(invites(colleague)).not.toContain('members.invite');
    // What one caller does to a list is not in the next one.
    for (const action of findActions(ownerA, { query })) action.about = a.sentinel;
    nothingOfA(findActions(ownerB, { query }), 'findActions');
    const cards = await Promise.all(
      [ownerA, colleague, ownerB, ownerA].map((ctx) => cardOf(ctx, 'records.update', update)),
    );
    expect(cards).toEqual([card, HIDDEN, HIDDEN, card]);

    expect(changed(before, await fingerprint(a)), 'what of tenant A changed').toEqual([]);

    // The controls: the owner reads the record, and each of the others changes their own row alone.
    const read = await run(ownerA, 'records.get', { typeId, id: recordId }, 'none');
    expect(JSON.stringify(read)).toContain(label);
    for (const { home, cookie } of others) {
      const set = await http(home, 'assistant.settingsSet', { speakAnswers: true }, cookie);
      expect(set).toEqual({ status: 200, data: { ...defaults, speakAnswers: true } });
    }
    expect(await settingsRow(a.ids.tenantId, ownerId)).toEqual(stored);
    expect((await http(a, 'assistant.settingsGet')).data).toEqual(own);
  });

  it('TAS8 attack 10: the assistant cannot switch its own asking off', async () => {
    const { b } = w;
    const path = 'assistant.settingsSet';
    const off = { askBeforeSaving: false };
    // The user has a row, and is asked.
    const asked = { askBeforeSaving: true, speakAnswers: true };
    for (const speakAnswers of [false, true]) {
      expect((await http(b, path, { askBeforeSaving: true, speakAnswers })).status).toBe(200);
    }
    const stored = await settingsRow(b.ids.tenantId, b.ids.ownerId);
    expect(stored).toMatchObject([{ ask_before_saving: true }]);
    const before = await fingerprint(b);

    for (const approval of APPROVALS) {
      expect(await run(ownerB, path, off, approval), approval).toEqual(NOT_FOUND);
    }
    expect(await cardOf(ownerB, path, off)).toEqual(HIDDEN);

    // A permit that names the switch covers that change, and helps nothing: the class decides.
    const change = {
      kind: 'update' as const,
      typeId: 'assistant_settings',
      recordId: b.ids.ownerId,
      values: [{ fieldId: 'askBeforeSaving', value: false }],
    };
    const permit: Permit = { source: 'words', changes: [{ ...change, used: false }] };
    expect(permitCovers(permit, change)).toBe(0);
    const rule = ruleOf(path);
    if (rule?.class !== 'never') throw new Error(`${path} has no row of class never`);
    for (const mode of MODES) {
      const decided = decide({
        class: rule.class,
        mode,
        autosave: true,
        askBeforeSaving: false,
        covered: true,
        reacts: false,
        savesInTurn: 0,
        dayAllowed: true,
      });
      expect(decided, mode).toBe('refuse');
    }
    // Nor do the user's own words become such a permit.
    const { sharedTypeId, nameFieldId } = w.shared;
    const names = new Map();
    const words = {
      typed: ['set ask before saving to false'],
      place: { typeId: change.typeId, recordId: change.recordId },
      schema: {
        types: [
          {
            id: sharedTypeId,
            names: ['Item'],
            create: true,
            update: true,
            fields: [{ id: nameFieldId, names: ['Name'], type: 'text' as const }],
          },
        ],
      },
    };
    const values = [{ field: 'ask before saving', piece: 'false' }];
    const answer = { changes: [{ kind: 'update', record: 'this', values }] };
    expect(readPermit(answer, { ...words, names })).toBeNull();

    expect(await settingsRow(b.ids.tenantId, b.ids.ownerId)).toEqual(stored);
    expect(changed(before, await fingerprint(b)), 'what of tenant B changed').toEqual([]);
    // The control: the user does it themselves.
    expect((await http(b, path, off)).data).toEqual({ ...asked, ...off });
  });

  it("TAS8 attack 17: a name that only contains the user's word, and two of one name, are asked", async () => {
    const { sharedTypeId: typeId, nameFieldId, uniqueFieldId } = w.shared;
    const solo = await newRecord('Solo');
    const bosch = await newRecord('Bosch');
    const twin = await newRecord('Twin');
    await newRecord('Twin');

    expect(await resolveName(ownerA, typeId, 'Solo')).toEqual({ kind: 'one', id: solo });
    expect(await resolveName(ownerA, typeId, 'Bo')).toEqual({ kind: 'none' });
    expect(await resolveName(ownerA, typeId, 'Twin')).toEqual({ kind: 'unclear' });

    const rule = ruleOf('records.update');
    if (rule?.class !== 'write') throw new Error('records.update is no write');
    /** The words name `record`; the model wants to save on the record `id`. */
    const ask = async (record: string, id: string) => {
      const answer = {
        changes: [{ kind: 'update', record, values: [{ field: 'Code', piece: 'K7' }] }],
      };
      const words = {
        typed: [`set the code of ${record} to K7`],
        place: {},
        schema: {
          types: [
            {
              id: typeId,
              names: ['Item'],
              create: true,
              update: true,
              fields: [
                { id: nameFieldId, names: ['Name'], type: 'text' as const },
                { id: uniqueFieldId, names: ['Code'], type: 'text' as const },
              ],
            },
          ],
        },
      };
      const wanted = namesIn(answer, words);
      expect(wanted).toEqual([{ of: typeId, name: record }]);
      const permit = readPermit(answer, { ...words, names: await resolveNames(ownerA, wanted) });
      const input = { typeId, id, expectedVersion: 1, values: { [uniqueFieldId]: 'K7' } };
      const decided = decide({
        class: rule.class,
        mode: 'on',
        autosave: true,
        askBeforeSaving: false,
        covered: rule.covers?.(permit, input) != null,
        reacts: false,
        savesInTurn: 0,
        dayAllowed: true,
      });
      return { permit, decided };
    };
    expect(await ask('Bo', bosch)).toEqual({ permit: null, decided: 'ask' });
    expect(await ask('Twin', twin)).toEqual({ permit: null, decided: 'ask' });
    // The control: one record of exactly that name.
    expect(await ask('Solo', solo)).toMatchObject({
      permit: { changes: [{ recordId: solo }] },
      decided: 'run',
    });
  });
});
