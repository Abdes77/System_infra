// The attacks of the independent review of the personal layer (track TUP5S09; the numbers are those
// of docs/design/part-47.md section 9) that no earlier step has a case for. The others stand in the
// files of their steps: matrix.test.ts, caller.test.ts, audit-quiet.test.ts, sweep.test.ts,
// forget.test.ts, load.test.ts; `attack 17` and `attack miscount` stand here too, so that this file
// alone goes red when the log tells or a deletion is not counted. Each case here makes what it needs
// in the world of this file.
// biome-ignore-all lint/suspicious/noTemplateCurlyInString: source text for the check to read
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { PersonalAnswer } from '@erp/api-contract';
import { ownColumns, ownRows, type PersonalUser, personalUser, readAuditPage } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { jobByName, runJob } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { accessDigest } from '../../src/ai/access.ts';
import { permissionsVersion } from '../../src/context.ts';
import { PERSONAL_SWEEP_JOB, registerPersonalSweepJob } from '../../src/jobs/personal-sweep.ts';
import { PERSONAL_PARTS, type PersonalPartEntry } from '../../src/personal/parts.ts';
import { usePersonalSwitch } from '../../src/testing.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { createPersonalWorld, mark, type Person, type PersonalWorld } from './support.ts';
import {
  addMembers,
  dropQueue,
  hasRow,
  leaver,
  NOW,
  openQueue,
  runSweep,
  type SweepTenant,
  seedUsers,
  stateOf,
  sweepTenant,
  thingsPart,
  writeThings,
} from './sweep-support.ts';

afterEach(() => usePersonalSwitch(null));
afterAll(removeSupportStaff);

const CASE_MS = 120_000;
const repo = join(import.meta.dirname, '..', '..', '..', '..');
const check = join(repo, 'tools', 'checks', 'personal-tables.mjs');

let w: PersonalWorld;
let queue: Awaited<ReturnType<typeof openQueue>>['queue'];
beforeAll(async () => {
  w = await createPersonalWorld(['audit.log']);
  resetJobs();
  queue = (await openQueue()).queue;
}, 240_000);
afterAll(async () => {
  await dropQueue();
  resetJobs();
}, 30_000);

const DAY = 86_400_000;
/** The time of a run, `days` after the time the sweep's tests judge by. */
const day = (days: number) => new Date(NOW.getTime() + days * DAY);

/** Makes `userId` a member of the tenant, as an accepted invitation does, or takes them out. */
async function setMember(t: SweepTenant, userId: string, member: boolean): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      'delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid',
      [t.tenantId, userId],
    );
    if (!member) return;
    await c.query(
      `insert into auth.member (id, organization_id, user_id, role, created_at)
       values (gen_random_uuid(), $1::uuid, $2::uuid, 'member', now())`,
      [t.tenantId, userId],
    );
  });
}
/** One run of the sweep at `at`, with the part whose rows are things; it must end `done`. */
async function sweepAt(t: SweepTenant, at: Date): Promise<void> {
  const ran = await runSweep(t, { now: at, parts: [thingsPart()] });
  expect(ran.error).toBeUndefined();
  expect(ran.outcome).toBe('done');
}

describe('attack 14: a statement that forgets the user', () => {
  it(
    'attack 14: a new query elsewhere and one of ours without its user fail the check, by SQL name, by Drizzle name, without ownRows and with the rows of another table',
    () => {
      const root = mkdtempSync(join(tmpdir(), 'attack-14-'));
      const put = (rel: string, text: string) => {
        mkdirSync(dirname(join(root, rel)), { recursive: true });
        writeFileSync(join(root, rel), text);
      };
      const places = () => {
        const r = spawnSync('node', [check, root], { encoding: 'utf8' });
        const lines = r.stderr.split('\n').filter((l) => l.startsWith('  '));
        return { status: r.status, files: [...new Set(lines.map((l) => l.trim().split(':')[0]))] };
      };
      const fn = (body: string) => `export async function f(tx: any, who: any) {\n${body}\n}\n`;
      const forgets: Record<string, string> = {
        // Elsewhere, by the tenant alone: every colleague's row.
        'packages/server/src/procedures/members.ts': fn(
          "return tx.query('select user_id, has_layout from tenant.personal_users where tenant_id = $1', [tx.tenantId]);",
        ),
        // The same through the table's definition.
        'packages/server/src/reports/who.ts': fn('return tx.select().from(personalUsers);'),
        // One of ours, in the personal folder, that left the condition out.
        'packages/server/src/personal/parts/layout.ts': fn(
          "const own = ownRows('personal_layouts', who);\n  return tx.query(`select 1 from tenant.personal_layouts where tenant_id = $1`, [...own.params]);",
        ),
        // One of ours that goes by the person a page is shown to.
        'packages/server/src/personal/parts/share.ts': fn(
          "const own = ownRows('personal_users', who);\n  return tx.query(`delete from tenant.personal_page_shares where ${own.text}`, [...own.params]);",
        ),
        // In a file that may name the tables.
        'packages/db/src/tenant-tables.ts': fn(
          "return tx.query('select count(*) from tenant.personal_values where tenant_id = $1', [tx.tenantId]);",
        ),
      };
      try {
        for (const [rel, text] of Object.entries(forgets)) put(rel, text);
        const found = places();
        expect(found.status).toBe(1);
        expect(found.files.sort()).toEqual(Object.keys(forgets).sort());
        // The control: the same statements with their user pass.
        rmSync(root, { recursive: true, force: true });
        put(
          'packages/server/src/personal/parts/layout.ts',
          fn(
            "const own = ownRows('personal_layouts', who);\n  return tx.query(`select 1 from tenant.personal_layouts where ${own.text}`, [...own.params]);",
          ),
        );
        put(
          'packages/server/src/personal/parts/share.ts',
          fn(
            "const own = ownRows('personal_page_shares', who);\n  return tx.query(`delete from tenant.personal_page_shares where ${own.text}`, [...own.params]);",
          ),
        );
        expect(places()).toEqual({ status: 0, files: [] });
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
      // And the tree as it stands holds no such statement.
      expect(spawnSync('node', [check], { encoding: 'utf8' }).status).toBe(0);
    },
    CASE_MS,
  );
});

/** A part `pages` that reads the row of whoever it is asked for, by the one builder of the wall. */
const readsOwnRow: Pick<PersonalPartEntry, 'load' | 'own'> = {
  async load(tx, who) {
    const own = ownRows('personal_users', who);
    const rows = await tx.query<{ id: string; layout: boolean; fields: boolean }>(
      `select user_id::text as id, has_layout as layout, has_fields as fields
         from tenant.personal_users where ${own.text}`,
      [...own.params],
    );
    return rows.map((r) => ({ id: r.id, title: `${r.layout}/${r.fields}`, position: 1 }));
  },
  own: (loaded) => ({ pages: (loaded as PersonalAnswer['pages']).map(({ id }) => ({ id })) }),
};

/** Runs `run` while the product's part `pages` reads as `readsOwnRow` does, then sets it back. */
async function withReadingPart(
  run: () => Promise<void>,
  reads: PersonalPartEntry['load'] = readsOwnRow.load,
): Promise<void> {
  const part = PERSONAL_PARTS.find((p) => p.key === 'pages') as PersonalPartEntry;
  const { load, own } = part;
  Object.assign(part, readsOwnRow, { load: reads });
  try {
    await run();
  } finally {
    Object.assign(part, { load, own });
  }
}

const resolved = async (who: Person, input?: unknown, headers?: Record<string, string>) => {
  const { status, data } = await w.call(who, 'config.resolved', input, headers);
  expect(status).toBe(200);
  return data as { personal?: PersonalAnswer };
};

describe('attack no access: the layer gives and changes no access', () => {
  it(
    'attack no access: config, permissionsVersion, configVersion and accessDigest are the same with and without rows of the part',
    async () => {
      const { owner } = w;
      /** What decides the access of a request, and what `config.resolved` answers beside the layer. */
      const access = async () => {
        const ctx = await w.contextOf(owner);
        const answer = (await resolved(owner)) as { personal?: PersonalAnswer; config: unknown };
        return {
          personal: answer.personal,
          decides: {
            config: ctx.config,
            answered: answer.config,
            configVersion: ctx.configVersion,
            grants: { ...ctx.grants },
            features: [...ctx.features],
            permissionsVersion: permissionsVersion(
              ctx.config.heldRoleIds,
              ctx.configVersion,
              ctx.attributesHash,
            ),
            accessDigest: accessDigest(ctx.config.heldRoleIds, ctx.policy),
          },
        };
      };
      const without = await access();
      expect(without.personal?.pages).toEqual([]);
      await mark(w.a.db, owner.userId, { layout: true, fields: true, pages: true });
      try {
        await withReadingPart(async () => {
          const withRows = await access();
          // The control: the layer is answered, so the rows were read.
          expect(withRows.personal?.pages.map(({ id }) => id)).toEqual([owner.userId]);
          expect(withRows.decides).toEqual(without.decides);
          expect(JSON.stringify(withRows.decides.config)).toBe(
            JSON.stringify(without.decides.config),
          );
        });
      } finally {
        await mark(w.a.db, owner.userId, { layout: false, fields: false, pages: false });
      }
    },
    CASE_MS,
  );
});

describe('attack 16: the second user of the same role', () => {
  it(
    'attack 16: config.resolved of both in turn, in one warm process: each is answered their own row of personal_users and nothing of the other',
    async () => {
      const { owner, colleague } = w;
      await mark(w.a.db, owner.userId, { layout: true, fields: false, pages: true });
      await mark(w.a.db, colleague.userId, { layout: false, fields: true, pages: true });
      const wanted = new Map([
        [owner, 'true/false'],
        [colleague, 'false/true'],
      ]);
      try {
        await withReadingPart(async () => {
          // In turn and again: what was read for one is kept for nobody.
          for (const me of [owner, colleague, owner, colleague, colleague, owner]) {
            const other = me === owner ? colleague : owner;
            const answer = await resolved(me);
            expect(answer.personal?.pages).toEqual([
              { id: me.userId, title: wanted.get(me), position: 1 },
            ]);
            expect(JSON.stringify(answer)).not.toContain(other.userId);
          }
        });
      } finally {
        for (const { userId } of [owner, colleague]) {
          await mark(w.a.db, userId, { layout: false, fields: false, pages: false });
        }
      }
    },
    CASE_MS,
  );

  it(
    'attack 16: both ask at the same moment, their readings interleaved: neither is answered what was read for the other',
    async () => {
      const { owner, colleague } = w;
      await mark(w.a.db, owner.userId, { layout: true, fields: true, pages: true });
      await mark(w.a.db, colleague.userId, { layout: false, fields: true, pages: true });
      const titleOf = new Map([
        [owner, 'true/true'],
        [colleague, 'false/true'],
      ]);
      // The part `fields`, asked first, holds each call until the other is there too, and both have
      // their rows before either answers: what a process keeps between two steps of a call is the
      // other user's by then.
      let steps = 0;
      let waiting: (() => void)[] = [];
      const meet = () =>
        new Promise<void>((go) => {
          waiting.push(go);
          if (waiting.length < 2) return;
          steps += 1;
          for (const next of waiting) next();
          waiting = [];
        });
      const fields = PERSONAL_PARTS.find((p) => p.key === 'fields') as PersonalPartEntry;
      const loadFields = fields.load;
      fields.load = async () => {
        await meet();
        return [];
      };
      const load: PersonalPartEntry['load'] = async (tx, who, ctx, own) => {
        const rows = await readsOwnRow.load?.(tx, who, ctx, own);
        await meet();
        return rows;
      };
      try {
        await withReadingPart(async () => {
          for (let round = 0; round < 5; round++) {
            const pair = round % 2 === 0 ? [owner, colleague] : [colleague, owner];
            const answers = await Promise.all(pair.map((me) => resolved(me)));
            for (const [i, me] of pair.entries()) {
              const other = me === owner ? colleague : owner;
              expect(answers[i]?.personal?.pages).toEqual([
                { id: me.userId, title: titleOf.get(me), position: 1 },
              ]);
              expect(JSON.stringify(answers[i])).not.toContain(other.userId);
            }
          }
        }, load);
        // The control: the calls did meet, twice a round.
        expect(steps).toBe(10);
      } finally {
        Object.assign(fields, { load: loadFields });
        for (const { userId } of [owner, colleague]) {
          await mark(w.a.db, userId, { layout: false, fields: false, pages: false });
        }
      }
    },
    CASE_MS,
  );

  it(
    'attack 16: the colleague names the first user in the call and is answered as themselves; no PersonalUser is made or changed outside its maker',
    async () => {
      const { owner, colleague } = w;
      await mark(w.a.db, owner.userId, { layout: true, pages: true });
      await mark(w.a.db, colleague.userId, { fields: true, pages: true });
      try {
        await withReadingPart(async () => {
          const named = { userId: owner.userId, user: { id: owner.userId }, who: owner.userId };
          const headers = { 'x-user-id': owner.userId, 'x-personal-user': owner.userId };
          for (const input of [undefined, named]) {
            const answer = await resolved(colleague, input, headers);
            expect(answer.personal?.pages.map(({ id }) => id)).toEqual([colleague.userId]);
            expect(JSON.stringify(answer)).not.toContain(owner.userId);
          }
          // The control: the owner is served their own.
          const own = await resolved(owner);
          expect(own.personal?.pages.map(({ id }) => id)).toEqual([owner.userId]);
        });
      } finally {
        for (const { userId } of [owner, colleague]) {
          await mark(w.a.db, userId, { layout: false, fields: false, pages: false });
        }
      }
      // What says whose rows are meant cannot be copied, changed or written by hand.
      const mine = personalUser(colleague.tenantId, colleague.userId);
      const forged: unknown[] = [
        { ...mine, userId: owner.userId },
        { tenantId: owner.tenantId, userId: owner.userId },
        Object.create(mine, { userId: { value: owner.userId } }),
        owner.userId,
        null,
        undefined,
      ];
      for (const who of forged) {
        expect(() => ownRows('personal_users', who as PersonalUser)).toThrow(TypeError);
        expect(() => ownColumns('personal_users', who as PersonalUser)).toThrow(TypeError);
      }
      expect(Object.isFrozen(mine)).toBe(true);
      expect(() => {
        (mine as { userId: string }).userId = owner.userId;
      }).toThrow(TypeError);
      expect(ownRows('personal_users', mine).params).toEqual([
        colleague.tenantId.toLowerCase(),
        colleague.userId.toLowerCase(),
      ]);
    },
    CASE_MS,
  );
});

describe('attack 17: the admin and the log', () => {
  it(
    'attack 17: a colleague changes their own app, and the page of the log an admin reads is the same as before, its cursor too',
    async () => {
      const { owner, colleague } = w;
      const page = async (input: Record<string, unknown>) => {
        const { status, data } = await w.call(owner, 'audit.list', input);
        expect(status).toBe(200);
        return data as { items: { id: string }[]; nextCursor: string | null };
      };
      const asked = [
        {},
        { limit: 2 },
        { actorUserId: colleague.userId },
        { objectKind: 'personal' },
      ];
      const pages = () => Promise.all(asked.map(page));
      const stored = () =>
        w.a.db.read((tx) => readAuditPage(tx, {}, null, 100, { reader: 'staff' }));
      const [before, all] = [await pages(), await stored()];
      expect(before[0]?.items.length).toBeGreaterThan(2);
      try {
        await mark(w.a.db, colleague.userId, { layout: true, pages: true });
        // The control: the row is in the log, the newest of it.
        const now = await stored();
        expect(now.rows[0]).toMatchObject({
          action: 'personal.changed',
          object_id: colleague.userId,
        });
        expect(now.rows[0]?.id).not.toBe(all.rows[0]?.id);
        expect(await pages()).toEqual(before);
        expect((await page({ action: 'personal.changed' })).items).toEqual([]);
      } finally {
        await mark(w.a.db, colleague.userId, { layout: false, pages: false });
      }
    },
    CASE_MS,
  );
});

describe('attack leaver: removed, 31 days, invited again on the day of the deletion', () => {
  /** A member with things of their own who is removed, and noted as gone by the run of day 0. */
  async function removed(): Promise<{ t: SweepTenant; user: string }> {
    const t = await sweepTenant();
    const [user] = (await addMembers(t, 1)) as [string];
    await seedUsers(t, [user], { things: ['a', 'b'] });
    await setMember(t, user, false);
    await sweepAt(t, day(0));
    expect((await stateOf(t))[user]).toEqual({
      goneSince: day(0).toISOString(),
      sweptAt: day(0).toISOString(),
      things: ['a', 'b'],
    });
    return { t, user };
  }

  it(
    'attack leaver: back before the run of day 31, everything is there, and a later leaving counts its 30 days anew',
    async () => {
      const { t, user } = await removed();
      await setMember(t, user, true);
      await sweepAt(t, day(31));
      expect((await stateOf(t))[user]).toEqual({
        goneSince: null,
        sweptAt: day(31).toISOString(),
        things: ['a', 'b'],
      });
      // Out again the day after: the old date is gone, so nothing is deleted for 30 days more.
      await setMember(t, user, false);
      await sweepAt(t, day(32));
      await sweepAt(t, day(61));
      expect((await stateOf(t))[user]).toEqual({
        goneSince: day(32).toISOString(),
        sweptAt: day(61).toISOString(),
        things: ['a', 'b'],
      });
      await sweepAt(t, day(63));
      expect((await stateOf(t))[user]).toBeUndefined();
      expect(await hasRow(t, user)).toBe(false);
    },
    CASE_MS,
  );

  it(
    'attack leaver: back after the run of day 31, nothing of before is there, and what they make then is their own and stays',
    async () => {
      const { t, user } = await removed();
      await sweepAt(t, day(31));
      expect((await stateOf(t))[user]).toBeUndefined();
      expect(await hasRow(t, user)).toBe(false);
      // Invited again the same day: a new start, with no date of the old leaving on it.
      await setMember(t, user, true);
      await writeThings(t, user, ['new']);
      expect((await stateOf(t))[user]).toEqual({ goneSince: null, sweptAt: null, things: ['new'] });
      await sweepAt(t, day(31.5));
      await sweepAt(t, day(33));
      expect((await stateOf(t))[user]).toEqual({
        goneSince: null,
        sweptAt: day(33).toISOString(),
        things: ['new'],
      });
      // The owner of the workspace lost nothing by any of it.
      expect(await hasRow(t, t.member)).toBe(false);
    },
    CASE_MS,
  );
});

describe('attack miscount: a part that deletes other rows than those it read', () => {
  it(
    'attack miscount: nothing of the leaver goes, their row stays for the next run, and the run says that it failed',
    async () => {
      const t = await sweepTenant();
      const gone = await leaver(t, { goneSince: day(-31), things: ['a', 'b'] });
      const whole = thingsPart();
      const miscounts = thingsPart(2, {
        async forget(tx, who) {
          const { read, deleted } = await whole.forget(tx, who);
          return { read, deleted: deleted + 1 };
        },
      });
      const ran = await runSweep(t, { now: day(0), parts: [miscounts] });
      expect(ran.outcome).toBe('failed');
      expect((await stateOf(t))[gone]).toEqual({
        goneSince: day(-31).toISOString(),
        sweptAt: null,
        things: ['a', 'b'],
      });
      // The control: the same leaver with a part that counts right is forgotten whole.
      await sweepAt(t, day(0));
      expect((await stateOf(t))[gone]).toBeUndefined();
    },
    CASE_MS,
  );
});

describe('attack two companies: a member of two tenants with a layer in one', () => {
  it(
    'attack two companies: the other workspace reads nothing of it, its sweep leaves it, and leaving one takes nothing in the other',
    async () => {
      const [here, there] = [await sweepTenant(), await sweepTenant()];
      const [user] = (await addMembers(here, 1)) as [string];
      await setMember(there, user, true);
      await seedUsers(here, [user], { things: ['mine'] });
      const kept = { goneSince: null, sweptAt: null, things: ['mine'] };

      // The other workspace: no row by its own user, and none by the user of the first workspace
      // on its handle, nor the other way round.
      expect(await hasRow(there, user)).toBe(false);
      const whoHere = personalUser(here.tenantId, user);
      const whoThere = personalUser(there.tenantId, user);
      for (const [db, who] of [
        [there.db, whoHere],
        [here.db, whoThere],
        [there.db, whoThere],
      ] as const) {
        const own = ownRows('personal_users', who);
        const rows = await db.read((tx) =>
          tx.query(`select 1 from tenant.personal_users where ${own.text}`, [...own.params]),
        );
        expect(rows).toEqual([]);
      }
      // Its sweep, with the user a member there and after they left there, touches nothing here.
      await sweepAt(there, day(0));
      await setMember(there, user, false);
      await sweepAt(there, day(40));
      expect(await stateOf(there)).toEqual({});
      expect((await stateOf(here))[user]).toEqual(kept);

      // A layer in the second workspace too, then out of the first alone: being a member
      // elsewhere keeps nothing here, and what goes here goes here only.
      await setMember(there, user, true);
      await seedUsers(there, [user], { things: ['other'] });
      await setMember(here, user, false);
      await sweepAt(here, day(41));
      await sweepAt(here, day(73));
      expect((await stateOf(here))[user]).toBeUndefined();
      await sweepAt(there, day(73));
      expect((await stateOf(there))[user]).toEqual({
        goneSince: null,
        sweptAt: day(73).toISOString(),
        things: ['other'],
      });
    },
    CASE_MS,
  );
});

describe('attack unpaid: a workspace that does not pay', () => {
  /** Unpaid for so long that the workspace is read-only (`restricted`) or shut. */
  async function unpaid(t: SweepTenant, stage: 'restricted' | 'shut'): Promise<void> {
    const since = new Date(Date.now() - (stage === 'restricted' ? 20 : 40) * DAY);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since) values ($1::uuid, $2)
         on conflict (tenant_id) do update
           set past_due_since = excluded.past_due_since, updated_at = now()`,
        [t.tenantId, since],
      ),
    );
  }

  it.each(['restricted', 'shut'] as const)(
    'attack unpaid: %s, the real job goes on: a member is never read as gone, and what a leaver left goes when its time has come',
    async (stage) => {
      registerPersonalSweepJob();
      expect(jobByName(PERSONAL_SWEEP_JOB)).toMatchObject({ account: 'records', feature: 'core' });
      const t = await sweepTenant();
      const gone = await leaver(t, { goneSince: new Date(Date.now() - 31 * DAY) });
      const lately = await leaver(t, { goneSince: new Date(Date.now() - 29 * DAY) });
      await writeThings(t, t.member, ['kept']);
      await unpaid(t, stage);

      // As its schedule sends it: no event, no reference.
      await queue.send('bulk', {
        v: 1,
        job: PERSONAL_SWEEP_JOB,
        tenantId: t.tenantId,
        ref: null,
        n: 0,
      });
      const [job] = await queue.fetch('bulk', { batchSize: 1, tenantIds: [t.tenantId] });
      expect(job).toBeDefined();
      expect(await runJob(job as NonNullable<typeof job>, { queue })).toBe('done');

      const state = await stateOf(t);
      // Not paying is not leaving: the member's row stays, without a date, and their things too.
      expect(state[t.member]).toMatchObject({ goneSince: null, things: ['kept'] });
      expect(state[t.member]?.sweptAt).not.toBeNull();
      // The write passes in this stage: who left 31 days ago is forgotten, who left 29 days ago is not.
      expect(await hasRow(t, gone)).toBe(false);
      expect(await hasRow(t, lately)).toBe(true);
    },
    CASE_MS,
  );
});
