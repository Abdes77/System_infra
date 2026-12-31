// The staff procedures `finder.*` (TLFCS15, docs/design/part-39.md section 9.7, "Staff"): who may
// call which of the four, a change and its staff audit row together or not at all, every refusal
// without a trace, and the form of both lists.
//
// `finder.changes.undo` passes the gate with `advertising.read`, so the staff matrix and
// coverage.test.ts see only that. That it needs the permission of the change's own kind is proven
// here, in the cases named after a role.
//
// The catalogue in use is one for the whole of `erp_test`: each case that writes runs in `scene`,
// which holds the lock of `holdFinderCatalogue`.
import { adminContract, contractToJson } from '@erp/api-contract-admin';
import { authDb, platformApi, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { pollUntil, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { holdFinderCatalogue } from '../../../db/test/finder-catalogue.ts';
import { changesSomething, staffAudit } from '../../src/audit.ts';
import {
  activateCatalogue,
  contentOf,
  FINDER_CHANGE_KINDS,
  noteFinderChange,
} from '../../src/finder/index.ts';
import type { FinderChangeKind } from '../../src/finder/types.ts';
import { type AdminTestOptions, adminTestApp } from '../../src/testing.ts';

const LIST = 'finder.catalogue.list';
const ACTIVATE = 'finder.catalogue.activate';
const CHANGES = 'finder.changes.list';
const UNDO = 'finder.changes.undo';

const A = '2026-08-19.0';
const B = '2026-09-17.0';
const C = '2026-10-21.0';

/** The release and its `content`: the rows of this file name no country. */
const held = (release: string) => ({ release, content: contentOf(release, {}) });
const REASON = 'The new month is complete';

type State = 'importing' | 'ready' | 'active' | 'old';

interface Scene {
  /** The migrator, outside any transaction. */
  c: SqlRunner;
  /** Everything both tables hold, as text. */
  image(): Promise<string>;
  /** Every change, oldest first. */
  changes(): Promise<Record<string, unknown>[]>;
}

/** `fn` with these releases and an empty record committed as the only rows; then all is put back. */
async function scene(given: Record<string, State>, fn: (s: Scene) => Promise<void>): Promise<void> {
  const hold = await holdFinderCatalogue();
  try {
    await withConn('migrator', 'platform', async (c) => {
      await c.query('delete from platform.finder_catalogues');
      await c.query('delete from platform.finder_changes');
      await c.query(
        `insert into platform.finder_catalogues
           (release, source, state, places, imported_at, activated_at)
         select g.key, 'overture', g.value, 1200, now(),
                case when g.value in ('active', 'old') then '2026-02-01T00:00:00Z'::timestamptz end
           from jsonb_each_text($1::jsonb) g`,
        [JSON.stringify(given)],
      );
      await fn({
        c,
        async image() {
          return JSON.stringify([
            await c.query('select to_jsonb(t) as r from platform.finder_catalogues t order by 1'),
            await c.query('select to_jsonb(t) as r from platform.finder_changes t order by 1'),
          ]);
        },
        changes: () =>
          c.query(
            `select id, kind, before, after, reason, by, undo_of
               from platform.finder_changes order by created_at, id`,
          ),
      });
    });
  } finally {
    await hold.release();
  }
}

/**
 * A new staff member. Without `permissions` the role's are read from `staff.roles`, as in use; with
 * them it is a custom role that holds just these.
 */
function person(
  roleKey: string,
  permissions?: readonly string[],
  deps: Omit<AdminTestOptions, 'session'> = {},
) {
  const staffId = newId();
  const app = adminTestApp({
    session: { staffId, roleKey, secondFactor: true },
    ...(permissions ? { rolePermissions: () => permissions } : {}),
    ...deps,
  });
  return {
    staffId,
    call: app.call,
    /** The staff audit rows of this person, oldest first. */
    audit: () =>
      withConn('migrator', 'platform', (c) =>
        c.query<{ action: string; target: string | null; detail: Record<string, unknown> }>(
          `select action, target, detail from platform.staff_audit
            where staff_id = $1::uuid order by at, id`,
          [staffId],
        ),
      ),
  };
}
type Person = ReturnType<typeof person>;

/** The answer of a call that must succeed. */
async function answer<T>(who: Pick<Person, 'call'>, procedure: string, input: unknown): Promise<T> {
  const res = await who.call(procedure, input);
  expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
}

/** Puts `release` into use as `who`; the id of the change. */
async function switchTo(s: Scene, who: Person, release: string): Promise<string> {
  await answer(who, ACTIVATE, { ...held(release), reason: REASON });
  return String((await s.changes()).at(-1)?.id);
}

/** A call of each of the four that would succeed for one who may. */
const fourCalls = (change: string): [string, unknown][] => [
  [LIST, {}],
  [CHANGES, {}],
  [ACTIVATE, { ...held(A), reason: REASON }],
  [UNDO, { id: change, reason: REASON }],
];

interface Changes {
  changes: { id: string; undone: boolean; canUndo: boolean; undoOf: string | null }[];
  next: string | null;
}

const invalid = (path: string, code: string) => ({
  status: 422,
  data: { code: 'VALIDATION', data: { issues: [{ path, code }] } },
});
const conflict = (reason: string) => ({
  status: 409,
  data: { code: 'CONFLICT', data: { reason } },
});
const NOT_FOUND = { status: 404, data: { code: 'NOT_FOUND' } };
const FORBIDDEN = { status: 403, data: { code: 'FORBIDDEN' } };

describe('who may call what', () => {
  it('the contract names advertising.read for the lists and the undo, advertising.manage for the switch', () => {
    const own = contractToJson(adminContract).procedures.filter((p) =>
      [LIST, ACTIVATE, CHANGES, UNDO].includes(p.path),
    );
    expect(Object.fromEntries(own.map((p) => [p.path, p.meta]))).toEqual({
      [LIST]: { feature: 'admin.core', permission: 'advertising.read' },
      [ACTIVATE]: { feature: 'admin.core', permission: 'advertising.manage' },
      [CHANGES]: { feature: 'admin.core', permission: 'advertising.read' },
      [UNDO]: { feature: 'admin.core', permission: 'advertising.read' },
    });
    expect([LIST, ACTIVATE, CHANGES, UNDO].map(changesSomething)).toEqual([
      false,
      true,
      false,
      true,
    ]);
    // No field of what they take or answer is about a tenant.
    expect(JSON.stringify(own.map((p) => [p.input, p.output]))).not.toMatch(/tenant/i);
  });

  it('no session: 401 on all four; a role with only usage.read: 403 on all four; nothing written', async () => {
    await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
      const change = await switchTo(s, person('owner'), B);
      const before = await s.image();
      const nobody = adminTestApp({ session: null });
      const usage = person('usage-only', ['usage.read']);
      for (const [procedure, input] of fourCalls(change)) {
        expect(await nobody.call(procedure, input), procedure).toMatchObject({
          status: 401,
          data: { code: 'UNAUTHENTICATED' },
        });
        expect(await usage.call(procedure, input), procedure).toMatchObject(FORBIDDEN);
      }
      expect(await s.image()).toBe(before);
      expect(await usage.audit()).toEqual([]);
    });
  });

  it('support: reads both lists, cannot switch, cannot undo a catalogue change; nothing written', async () => {
    await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
      const change = await switchTo(s, person('owner'), B);
      const before = await s.image();
      const support = person('support');
      expect(await answer(support, LIST, {})).toMatchObject({
        releases: [{ release: B }, { release: A }],
      });
      expect(await answer(support, CHANGES, {})).toMatchObject({
        changes: [{ id: change, undone: false, canUndo: false }],
      });
      expect(await support.call(ACTIVATE, { ...held(A), reason: REASON })).toMatchObject(FORBIDDEN);
      // This one passes the gate: the handler refuses it for the kind of the change.
      expect(await support.call(UNDO, { id: change, reason: REASON })).toMatchObject(FORBIDDEN);
      expect(await s.image()).toBe(before);
      expect(await support.audit()).toEqual([]);
    });
  });

  it.each([
    ['owner', 'owner', undefined],
    [
      'a role with advertising.read and advertising.manage',
      'finder-manager',
      ['advertising.read', 'advertising.manage'],
    ],
  ] as const)('%s: reads, switches and undoes', async (_name, roleKey, permissions) => {
    await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
      const change = await switchTo(s, person('owner'), B);
      const who = person(roleKey, permissions);
      await answer(who, LIST, {});
      const listed = await answer<Changes>(who, CHANGES, {});
      expect(listed.changes).toMatchObject([{ id: change, canUndo: true }]);
      await answer(who, UNDO, { id: change, reason: REASON });
      expect(await answer(who, ACTIVATE, { ...held(B), reason: REASON })).toEqual({
        release: B,
        previous: A,
      });
      // The two changes, and no row for the lists.
      expect((await who.audit()).map((r) => r.action)).toEqual([UNDO, ACTIVATE]);
    });
  });

  it('a role with advertising.manage alone switches, but neither reads nor undoes', async () => {
    await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
      const who = person('manage-only', ['advertising.manage']);
      const change = await switchTo(s, who, B);
      const before = await s.image();
      for (const [procedure, input] of fourCalls(change)) {
        if (procedure === ACTIVATE) continue;
        expect(await who.call(procedure, input), procedure).toMatchObject(FORBIDDEN);
      }
      expect(await s.image()).toBe(before);
      expect((await who.audit()).map((r) => r.action)).toEqual([ACTIVATE]);
    });
  });

  it('a change of a kind nobody knows: canUndo is false and the undo refused, whatever one holds', async () => {
    await scene({}, async (s) => {
      const owner = person('owner');
      const id = await noteFinderChange(authDb('admin'), {
        kind: 'nobody_knows',
        subject: 'SE',
        before: 1,
        after: 2,
        reason: REASON,
        by: owner.staffId,
      });
      const before = await s.image();
      for (const who of [owner, person('support')]) {
        const { changes } = await answer<Changes>(who, CHANGES, {});
        expect(changes).toMatchObject([{ id, undone: false, canUndo: false }]);
        expect(await who.call(UNDO, { id, reason: REASON })).toMatchObject(
          conflict('not_undoable'),
        );
        expect(await who.audit()).toEqual([]);
      }
      expect(await s.image()).toBe(before);
    });
  });

  it('each kind asks for its own permission: that of another kind does not help', async () => {
    // Later tracks add kinds with other permissions; one of them, for this case only.
    const kinds = FINDER_CHANGE_KINDS as Record<string, FinderChangeKind>;
    kinds.test_price = { permission: 'plans.write', undo: async () => 'undone' };
    try {
      await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
        const release = await switchTo(s, person('owner'), B);
        const price = await noteFinderChange(authDb('admin'), {
          kind: 'test_price',
          subject: 'SE',
          before: 1,
          after: 2,
          reason: REASON,
          by: newId(),
        });
        const before = await s.image();
        const roles = [
          {
            who: person('m', ['advertising.read', 'advertising.manage']),
            may: release,
            not: price,
          },
          { who: person('p', ['advertising.read', 'plans.write']), may: price, not: release },
        ];
        for (const { who, may, not } of roles) {
          const { changes } = await answer<Changes>(who, CHANGES, {});
          expect(Object.fromEntries(changes.map((c) => [c.id, c.canUndo]))).toEqual({
            [may]: true,
            [not]: false,
          });
          expect(await who.call(UNDO, { id: not, reason: REASON })).toMatchObject(FORBIDDEN);
          expect(await who.audit()).toEqual([]);
        }
        expect(await s.image()).toBe(before);
        for (const { who, may } of roles) {
          await answer(who, UNDO, { id: may, reason: REASON });
          expect(await who.audit()).toMatchObject([{ target: `finder:change:${may}` }]);
        }
      });
    } finally {
      delete kinds.test_price;
    }
  });
});

describe('a change, its undo and the undo of the undo', () => {
  it('every tenant reads the right release after each; three changes, three audit rows', async () => {
    await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
      const owner = person('owner');
      const inUse = () => platformApi('client').finder_catalogue_active();

      expect(await answer(owner, ACTIVATE, { ...held(B), reason: `  ${REASON} ` })).toEqual({
        release: B,
        previous: A,
      });
      expect(await inUse()).toBe(B);
      const change = String((await s.changes())[0]?.id);

      // An id is one id in capitals too, and the audit row names it as the database writes it.
      const undo = await answer<{ id: string }>(owner, UNDO, {
        id: change.toUpperCase(),
        reason: 'Too few places in it',
      });
      expect(await inUse()).toBe(A);

      const again = await answer<{ id: string }>(owner, UNDO, {
        id: undo.id,
        reason: 'It was complete after all',
      });
      expect(await inUse()).toBe(B);

      const row = { kind: 'catalogue', by: owner.staffId };
      expect(await s.changes()).toEqual([
        {
          ...row,
          id: change,
          before: held(A),
          after: held(B),
          reason: REASON,
          undo_of: null,
        },
        {
          ...row,
          id: undo.id,
          before: held(B),
          after: held(A),
          reason: 'Too few places in it',
          undo_of: change,
        },
        {
          ...row,
          id: again.id,
          before: held(A),
          after: held(B),
          reason: 'It was complete after all',
          undo_of: undo.id,
        },
      ]);
      expect(await owner.audit()).toEqual([
        {
          action: ACTIVATE,
          target: 'finder:catalogue',
          detail: {
            input: { ...held(B), reason: `  ${REASON} ` },
            requestId: expect.any(String),
            previous: A,
          },
        },
        {
          action: UNDO,
          target: `finder:change:${change}`,
          detail: {
            input: { id: change.toUpperCase(), reason: 'Too few places in it' },
            requestId: expect.any(String),
          },
        },
        {
          action: UNDO,
          target: `finder:change:${undo.id}`,
          detail: {
            input: { id: undo.id, reason: 'It was complete after all' },
            requestId: expect.any(String),
          },
        },
      ]);
      // Only the last one can be undone.
      const { changes } = await answer<Changes>(owner, CHANGES, {});
      expect(changes).toMatchObject([
        { id: again.id, undoOf: undo.id, undone: false, canUndo: true },
        { id: undo.id, undoOf: change, undone: true, canUndo: false },
        { id: change, undoOf: null, undone: true, canUndo: false },
      ]);
    });
  });

  it('a failure after the change leaves no change row, no audit row and the old release', async () => {
    await scene({ [A]: 'old', [B]: 'active', [C]: 'ready' }, async (s) => {
      const change = await noteFinderChange(authDb('admin'), {
        kind: 'catalogue',
        subject: 'places',
        before: held(A),
        after: held(B),
        reason: REASON,
        by: newId(),
      });
      const before = await s.image();
      const reported: string[] = [];
      const seen: unknown[] = [];
      // The audit row is written, and then the transaction fails.
      const owner = person('owner', undefined, {
        audit: async (entry, conn) => {
          await staffAudit(entry, conn);
          const [row] = conn
            ? await conn.query(
                `select platform_api.finder_catalogue_active() as release,
                        (select count(*)::int from platform.finder_changes) as changes,
                        (select count(*)::int from platform.staff_audit where id = $1::uuid) as audit`,
                [entry.id],
              )
            : [];
          seen.push(row);
          throw new Error('the connection is gone');
        },
        reportError: (error) => void reported.push((error as Error).message),
      });
      for (const [procedure, input] of [
        [ACTIVATE, { ...held(C), reason: REASON }],
        [UNDO, { id: change, reason: REASON }],
      ] as const) {
        expect((await owner.call(procedure, input)).status, procedure).toBe(500);
        expect(await s.image(), procedure).toBe(before);
      }
      // Inside each transaction all three were there.
      expect(seen).toEqual([
        { release: C, changes: 2, audit: 1 },
        { release: A, changes: 2, audit: 1 },
      ]);
      expect(reported).toEqual(['the connection is gone', 'the connection is gone']);
      expect(await owner.audit()).toEqual([]);
    });
  });
});

describe('finder.catalogue.activate', () => {
  it('a release in use already: answered again, no new change', async () => {
    await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
      const owner = person('owner');
      await switchTo(s, owner, B);
      const before = await s.image();
      expect(await answer(owner, ACTIVATE, { ...held(B), reason: REASON })).toEqual({
        release: B,
        previous: B,
      });
      expect(await s.image()).toBe(before);
      expect(await s.changes()).toHaveLength(1);
      // The call succeeded, so it is audited like any other.
      expect((await owner.audit()).map((r) => r.detail.previous)).toEqual([A, B]);
    });
  });

  it('refuses a release that is unknown, malformed, not complete or without files, and a poor reason', async () => {
    await scene({ [A]: 'active', [B]: 'importing', [C]: 'old' }, async (s) => {
      await s.c.query(
        'update platform.finder_catalogues set cleaned_at = now() where release = $1::text',
        [C],
      );
      const before = await s.image();
      const owner = person('owner');
      const cases: [string, string, object][] = [
        ['2026-12-16.0', REASON, NOT_FOUND],
        [B, REASON, invalid('release', 'not_ready')],
        [C, REASON, invalid('release', 'not_ready')],
        ['', REASON, invalid('release', 'invalid_release')],
        ['latest', REASON, invalid('release', 'invalid_release')],
        [`${A}\u0000`, REASON, invalid('release', 'invalid_release')],
        [`${A}\n`, REASON, invalid('release', 'invalid_release')],
        [A, ' \n ', invalid('reason', 'required')],
        [A, ' ab ', invalid('reason', 'too_short')],
        [A, 'x'.repeat(501), invalid('reason', 'too_long')],
      ];
      for (const [release, reason, refusal] of cases) {
        expect(
          await owner.call(ACTIVATE, { ...held(release), reason }),
          JSON.stringify([release, reason.slice(0, 5)]),
        ).toMatchObject(refusal);
      }
      expect(await s.image()).toBe(before);
      expect(await owner.audit()).toEqual([]);
    });
  });

  it('takes a reason of 3 and of 500 characters, counted as the database counts them', async () => {
    await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
      const owner = person('owner');
      await answer(owner, ACTIVATE, { ...held(B), reason: ' abc ' });
      // Each of these is one character and two units of a JavaScript text.
      const long = '\u{1F30D}'.repeat(500);
      await answer(owner, ACTIVATE, { ...held(A), reason: long });
      expect((await s.changes()).map((r) => r.reason)).toEqual(['abc', long]);
    });
  });

  it('somebody else was faster: changed_since, and their release stays', async () => {
    await scene({ [A]: 'active', [B]: 'ready', [C]: 'ready' }, async (s) => {
      const owner = person('owner');
      await withConn('admin', 'platform', async (other) => {
        const [me] = await other.query<{ pid: number }>('select pg_backend_pid() as pid');
        await other.query('begin');
        await activateCatalogue(other, { ...held(C), reason: REASON, by: newId() });
        const late = owner.call(ACTIVATE, { ...held(B), reason: REASON });
        try {
          // It has read which release is in use, and now waits for the open switch.
          await pollUntil(async () => {
            const [row] = await s.c.query(
              `select exists (
                 select 1 from pg_stat_activity a
                  where a.usename = 'erp_admin' and $1::int = any(pg_blocking_pids(a.pid))) as waits`,
              [Number(me?.pid)],
            );
            return row?.waits === true;
          }, 2000);
          await other.query('commit');
        } catch (error) {
          await other.query('rollback');
          await late;
          throw error;
        }
        expect(await late).toMatchObject(conflict('changed_since'));
      });
      expect(await platformApi('client').finder_catalogue_active()).toBe(C);
      expect(await s.changes()).toHaveLength(1);
      expect(await owner.audit()).toEqual([]);
    });
  });
});

describe('finder.changes.undo', () => {
  it('refuses an unknown or malformed id, a poor reason, a value that changed since and a second undo', async () => {
    await scene({ [A]: 'active', [B]: 'ready', [C]: 'ready' }, async (s) => {
      const owner = person('owner');
      const toB = await switchTo(s, owner, B);
      const toC = await switchTo(s, owner, C);
      const late = person('owner');
      const refused = async (cases: [string, string, object][]) => {
        const before = await s.image();
        for (const [id, reason, refusal] of cases) {
          expect(
            await late.call(UNDO, { id, reason }),
            JSON.stringify([id, reason.slice(0, 5)]),
          ).toMatchObject(refusal);
        }
        expect(await s.image()).toBe(before);
      };
      await refused([
        [newId(), REASON, NOT_FOUND],
        ['', REASON, invalid('id', 'invalid_id')],
        ['x', REASON, invalid('id', 'invalid_id')],
        [`${toC}\n`, REASON, invalid('id', 'invalid_id')],
        [`{${toC}}`, REASON, invalid('id', 'invalid_id')],
        [toC, '', invalid('reason', 'required')],
        [toC, ' ab ', invalid('reason', 'too_short')],
        [toC, 'x'.repeat(501), invalid('reason', 'too_long')],
        [toB, REASON, conflict('changed_since')],
      ]);
      await answer(owner, UNDO, { id: toC, reason: REASON });
      await refused([[toC, REASON, conflict('already_undone')]]);
      expect(await late.audit()).toEqual([]);
    });
  });
});

describe('the lists', () => {
  it('releases newest first, with the counts per country and the days; nothing else', async () => {
    await scene({ [A]: 'active' }, async (s) => {
      const country = { places: 5, withSite: 3, withPhone: 4, packedBytes: 900 };
      await s.c.query(
        `insert into platform.finder_catalogues
           (release, source, state, places, countries, measured, imported_at, activated_at, cleaned_at)
         values
           ('2026-09-17.9', 'overture', 'old', 5, $1::jsonb, '{"SE": {"rows": 7}}',
            '2026-09-20T01:02:03Z', '2026-09-21T01:02:03Z', '2026-10-01T00:00:00Z'),
           -- In use once, cleaned and now imported anew: the state counts, not the old time.
           ('2026-09-17.10', 'overture', 'importing', null, $2::jsonb, '{}', null,
            '2026-09-22T01:02:03Z', null)`,
        [
          JSON.stringify({ SE: { ...country, files: 2, index: 'a hash' }, FI: country }),
          // A figure that was not noted is not shown as 0.
          JSON.stringify({ NO: { places: 0 } }),
        ],
      );
      const none = { withSite: null, withPhone: null, packedBytes: null };
      expect(await answer(person('support'), LIST, {})).toEqual({
        releases: [
          {
            release: '2026-09-17.10',
            source: 'overture',
            state: 'importing',
            content: contentOf('2026-09-17.10', { NO: { places: 0 } }),
            places: null,
            countries: [{ country: 'NO', places: 0, ...none }],
            importedAt: null,
            activatedAt: null,
            filesRemoved: false,
          },
          {
            release: '2026-09-17.9',
            source: 'overture',
            state: 'old',
            content: contentOf('2026-09-17.9', { SE: { index: 'a hash' }, FI: {} }),
            places: 5,
            countries: [
              { country: 'FI', ...country },
              { country: 'SE', ...country },
            ],
            importedAt: '2026-09-20T01:02:03.000Z',
            activatedAt: '2026-09-21T01:02:03.000Z',
            filesRemoved: true,
          },
          {
            release: A,
            source: 'overture',
            state: 'active',
            content: contentOf(A, {}),
            places: 1200,
            countries: [],
            importedAt: expect.any(String),
            activatedAt: '2026-02-01T00:00:00.000Z',
            filesRemoved: false,
          },
        ],
      });
    });
  });

  it('at most 60 releases, the newest; none is an empty list', async () => {
    await scene({}, async (s) => {
      const support = person('support');
      expect(await answer(support, LIST, {})).toEqual({ releases: [] });
      await s.c.query(
        `insert into platform.finder_catalogues (release, source, state)
         select to_char(date '2026-01-01' + i, 'YYYY-MM-DD') || '.0', 'overture', 'importing'
           from generate_series(0, 60) i`,
      );
      const { releases } = await answer<{ releases: { release: string }[] }>(support, LIST, {});
      expect(releases).toHaveLength(60);
      expect(releases[0]?.release).toBe('2026-03-02.0');
      expect(releases.at(-1)?.release).toBe('2026-01-02.0');
    });
  });

  it('changes newest first, 50 a page, by kind; nothing but the fields of the contract', async () => {
    await scene({}, async (s) => {
      const by = newId();
      // 1 is the oldest; every tenth is of another kind.
      await s.c.query(
        `insert into platform.finder_changes (id, kind, subject, before, after, reason, by, created_at)
         select gen_random_uuid(), case when i % 10 = 0 then 'law_switch' else 'share_price' end, 'SE',
                case when i > 1 then to_jsonb(i - 1) end, to_jsonb(i), 'Step ' || i, $1::uuid,
                '2026-11-01T00:00:00Z'::timestamptz + i * interval '1 minute'
           from generate_series(1, 52) i`,
        [by],
      );
      const support = person('support');
      type Page = { changes: Record<string, unknown>[]; next: string | null };
      const steps = (page: Page) => page.changes.map((r) => r.after);

      const first = await answer<Page>(support, CHANGES, {});
      expect(steps(first)).toEqual(Array.from({ length: 50 }, (_, i) => 52 - i));
      expect(first.next).toBe(first.changes.at(-1)?.id);
      const second = await answer<Page>(support, CHANGES, { cursor: first.next });
      expect(second).toEqual({
        changes: [2, 1].map((i) => ({
          id: expect.any(String),
          kind: 'share_price',
          subject: 'SE',
          before: i > 1 ? i - 1 : null,
          after: i,
          reason: `Step ${i}`,
          by,
          at: `2026-11-01T00:0${i}:00.000Z`,
          undoOf: null,
          undone: false,
          canUndo: false,
        })),
        next: null,
      });

      const kind = await answer<Page>(support, CHANGES, { kind: 'law_switch' });
      expect(steps(kind)).toEqual([50, 40, 30, 20, 10]);
      expect(kind.next).toBe(null);
      expect(await answer(support, CHANGES, { kind: 'catalogue' })).toEqual({
        changes: [],
        next: null,
      });
    });
  });

  it('a malformed kind or cursor is VALIDATION', async () => {
    const support = person('support');
    for (const kind of ['', 'x', 'Catalogue', 'catalogue\u0000', "a' or true"]) {
      expect(await support.call(CHANGES, { kind }), JSON.stringify(kind)).toMatchObject(
        invalid('kind', 'invalid_kind'),
      );
    }
    for (const cursor of ['', 'x', `${newId()}'`]) {
      expect(await support.call(CHANGES, { cursor }), JSON.stringify(cursor)).toMatchObject(
        invalid('cursor', 'invalid_cursor'),
      );
    }
    expect(await support.audit()).toEqual([]);
  });
});
