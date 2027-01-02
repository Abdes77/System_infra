// What staff do with the reports of visitors, the alarms, the cleaning and the numbers of the websites
// (TWS12S07b, autobuild/SPEC.md Q45.1205, Q45.1206): the list and working a report off, who may do
// which, that nothing of a report stands in an alert, a mail, an audit row, a log line or the company's
// own log, and the exact edge of every alarm and every term. What depends on the clock of the database
// runs in one transaction, where that clock stands still.
import type { StaffSiteDetail, StaffSiteReport } from '@erp/api-contract-admin';
import {
  authDb,
  platformApi,
  type SiteMeasureKind,
  type SqlRunner,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { emptySite } from '../../../server/test/sites/store-support.ts';
import { nameSite, platformSql, removeSiteNames } from '../../../server/test/sites/support.ts';
import { evaluateRules } from '../../src/fleet/alerts.ts';
import { alertEmailText, alertText } from '../../src/fleet/text.ts';
import type { FleetContext } from '../../src/fleet/tick.ts';
import {
  SITES_ENTRIES_FAILING_RULE,
  SITES_FAILING_RULE,
  SITES_REFUSING_RULE,
  SITES_REPORTED_RULE,
} from '../../src/sites/alert-rules.ts';
import { sitesPart } from '../../src/sites/part.ts';
import { closeSiteReport, REPORTS_PAGE } from '../../src/sites/reports.ts';
import {
  accessOf,
  answer,
  company,
  conflict,
  FORBIDDEN,
  GET,
  invalid,
  member,
  NOT_FOUND,
  REPORTS_CLOSE,
  REPORTS_LIST,
  removeCompanies,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const HOUR = 3_600_000;
const reader = member('reader', ['sites.read']);
const manager = member('manager', ['sites.read', 'sites.manage']);
let t: TestTenant;
let other: TestTenant;
beforeAll(async () => {
  [t, other] = await Promise.all([company(), company()]);
}, 60_000);
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await platformSql('delete from platform.alerts where subject_id = any($1::text[])', [
    [t.tenantId, other.tenantId],
  ]);
  await removeSiteNames();
  await removeCompanies();
});

interface Made {
  tenantId?: string;
  siteId?: string;
  at?: string;
  text?: string;
  email?: string | null;
  newSender?: boolean;
  state?: 'open' | 'done';
}
/** A report as the table has it; `at` is SQL for its time. */
async function report(over: Made = {}, db: SqlRunner = authDb('admin')): Promise<string> {
  const id = newId();
  const { at = 'now()', state = 'open' } = over;
  await db.query(
    `insert into platform.site_reports
       (id, command_id, tenant_id, site_id, version_id, private, page, reason, text, email, suspect,
        new_sender, state, at, done_at, done_by)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $2::uuid, false, 'home', 'fraud', $5, $6, false,
             $7, $8, ${at}, case when $8 = 'done' then now() end,
             case when $8 = 'done' then $2::uuid end)`,
    [
      ...[id, newId(), over.tenantId ?? t.tenantId, over.siteId ?? newId()],
      ...[over.text ?? 'A made-up report', over.email ?? null, over.newSender ?? true, state],
    ],
  );
  return id;
}
type Page = { reports: StaffSiteReport[]; nextCursor: string | null };
const list = (input: object, who = reader) => answer<Page>(who, REPORTS_LIST, input);

describe('staff.sites.reports.list', () => {
  it('shows what was typed as text, whose website it is, and what is known of the sender', async () => {
    const siteId = await emptySite(t);
    const host = await nameSite(t.tenantId, siteId, `r${siteId.slice(-12)}.sites.example.test`);
    const text = '<script>alert(1)</script> https://bad.example.test/ \u200fa';
    const id = await report({ siteId, text, email: 'visitor@example.test' });
    const { reports } = await list({ siteId });
    expect(reports).toEqual([
      {
        id,
        tenantId: t.tenantId,
        tenantName: expect.any(String),
        siteId,
        mainAddress: host,
        versionId: expect.any(String),
        private: false,
        page: 'home',
        reason: 'fraud',
        text,
        email: 'visitor@example.test',
        suspect: false,
        newSender: true,
        state: 'open',
        at: expect.stringMatching(/Z$/),
        doneAt: null,
        doneBy: null,
        note: null,
      },
    ]);
    // The company is not told that anybody looked, nor of the report.
    expect(await accessOf(t)).toEqual([]);
    expect(await reader.audit()).toEqual([]);
  });

  it('pages 50 at a time from the newest, and skips and repeats nothing while new ones come in', async () => {
    const siteId = newId();
    // Many of one time: the id decides.
    const at = `timestamptz '2026-06-01T10:00:00.123456Z'`;
    const ids = await Promise.all(
      Array.from({ length: 2 * REPORTS_PAGE + 7 }, (_, i) =>
        report({ siteId, at: i % 3 === 0 ? at : `${at} + interval '${i} microseconds'` }),
      ),
    );
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 3; page++) {
      const { reports, nextCursor } = await list({ siteId, ...(cursor && { cursor }) });
      expect(reports).toHaveLength(page < 2 ? REPORTS_PAGE : 7);
      seen.push(...reports.map(({ id }) => id));
      await report({ siteId });
      cursor = nextCursor ?? undefined;
    }
    expect(cursor).toBeUndefined();
    expect(new Set(seen)).toEqual(new Set(ids));
    expect(seen).toHaveLength(ids.length);
  });

  it('is cut by state, company and website, and refuses what is none of them', async () => {
    const siteId = newId();
    const [open, done] = [await report({ siteId }), await report({ siteId, state: 'done' })];
    const hers = await report({ siteId, tenantId: other.tenantId });
    const ids = async (input: object) =>
      (await list({ siteId, ...input })).reports.map((r) => r.id);
    expect(new Set(await ids({}))).toEqual(new Set([open, done, hers]));
    expect(await ids({ state: 'done' })).toEqual([done]);
    expect(await ids({ tenantId: other.tenantId })).toEqual([hers]);
    expect(await ids({ tenantId: t.tenantId, state: 'open' })).toEqual([open]);
    const codes = { tenantId: 'invalid_id', siteId: 'invalid_id', cursor: 'invalid_cursor' };
    for (const [path, code] of Object.entries(codes)) {
      for (const value of ['x', '', `${newId()}'`, 'WyJ4IiwieSJd']) {
        expect(await reader.call(REPORTS_LIST, { [path]: value })).toMatchObject(
          invalid(path, code),
        );
      }
    }
  });
});

describe('staff.sites.reports.close', () => {
  const close = (id: string, note = 'Looked at it, nothing wrong', who = manager) =>
    who.call(REPORTS_CLOSE, { id, note });

  it('works a report off once: the first note stays, and the audit row holds no word of it', async () => {
    const mark = `m${newId().slice(-12)}`;
    const id = await report({ text: `text-${mark}`, email: `${mark}@visitor.example.test` });
    const who = member('closer', ['sites.manage']);
    const done = await answer<StaffSiteReport>(who, REPORTS_CLOSE, { id, note: `  note-${mark} ` });
    expect(done).toMatchObject({ id, state: 'done', doneBy: who.staffId, note: `note-${mark}` });
    expect(await close(id, 'Another word')).toMatchObject(conflict('already_done'));
    const [row] = await platformSql(
      'select note, done_by from platform.site_reports where id = $1',
      [id],
    );
    expect(row).toMatchObject({ note: `note-${mark}`, done_by: who.staffId });
    const audit = await who.audit();
    expect(audit).toMatchObject([
      {
        action: REPORTS_CLOSE,
        target: `tenant:${t.tenantId}`,
        detail: { input: { id, note: '[redacted]' }, siteId: done.siteId },
      },
    ]);
    expect(JSON.stringify(audit)).not.toContain(mark);
    expect(await accessOf(t)).toEqual([]);
  });

  it('by two at once: one does it, the other is told', async () => {
    for (let round = 0; round < 10; round++) {
      const id = await report();
      const answers = await Promise.all([close(id, 'The first'), close(id, 'The second')]);
      expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
      const [row] = await platformSql('select note from platform.site_reports where id = $1', [id]);
      expect(row?.note).toBe(answers[0]?.status === 200 ? 'The first' : 'The second');
    }
  });

  it('wants a note and the right to change, and finds no report that is not there', async () => {
    const id = await report();
    expect(await close(newId())).toMatchObject(NOT_FOUND);
    expect(await close('x')).toMatchObject(invalid('id', 'invalid_id'));
    for (const [note, code] of [
      ['', 'required'],
      ['  ', 'required'],
      ['ab', 'too_short'],
      ['x'.repeat(501), 'too_long'],
    ] as const) {
      expect(await close(id, note), note.slice(0, 5)).toMatchObject(invalid('note', code));
    }
    expect(await close(id, undefined, reader)).toMatchObject(FORBIDDEN);
    expect(await member('nobody', ['tenants.read']).call(REPORTS_LIST, {})).toMatchObject(
      FORBIDDEN,
    );
    const [row] = await platformSql('select state from platform.site_reports where id = $1', [id]);
    expect(row?.state).toBe('open');
  });
});

describe('the alarm about one website', () => {
  const conditions = async (tenantIds = [t.tenantId, other.tenantId]) =>
    SITES_REPORTED_RULE.evaluate({ now: new Date(), tenantIds });
  const of = async (siteId: string) =>
    (await conditions()).filter(({ params }) => params.siteId === siteId);
  const at = (text: string) => `timestamptz '2026-06-02T10:00:00Z' + interval '${text}'`;

  it('comes with three different senders within 24 hours, not with three reports of one', async () => {
    const siteId = newId();
    for (let i = 0; i < 2; i++) await report({ siteId });
    for (let i = 0; i < 5; i++) await report({ siteId, newSender: false });
    await report({ siteId, state: 'done' });
    await report({ siteId, tenantId: other.tenantId });
    expect(await of(siteId)).toEqual([]);
    await report({ siteId });
    expect(await of(siteId)).toEqual([
      {
        key: `sites_reported:${t.tenantId}:${siteId}`,
        subjectId: t.tenantId,
        params: { tenantId: t.tenantId, siteId, count: 3 },
      },
    ]);
  });

  it('counts any 24 hours to the second, also long ago', async () => {
    const [within, over] = [newId(), newId()];
    for (const text of ['0 s', '5 h', '24 h']) await report({ siteId: within, at: at(text) });
    for (const text of ['0 s', '5 h', '24 h 1 s']) await report({ siteId: over, at: at(text) });
    expect([(await of(within)).length, (await of(over)).length]).toEqual([1, 0]);
  });

  it('ends when they are worked off, when staff stop the website, and with the company', async () => {
    const siteId = newId();
    const ids = [await report({ siteId }), await report({ siteId }), await report({ siteId })];
    expect(await of(siteId)).toHaveLength(1);
    const stopped = (status: string) =>
      platformSql(
        `insert into platform.site_states (tenant_id, site_id, status, stopped_code, flagged, read_at)
         values ($1::uuid, $2::uuid, $3, $4, false, now())
         on conflict (tenant_id, site_id) do update
           set status = excluded.status, stopped_code = excluded.stopped_code`,
        [t.tenantId, siteId, status, status === 'stopped' ? 'fraud' : null],
      );
    await stopped('live');
    expect(await of(siteId)).toHaveLength(1);
    await stopped('stopped');
    expect(await of(siteId)).toEqual([]);
    await stopped('paused');
    expect(await of(siteId)).toHaveLength(1);
    await answer(manager, REPORTS_CLOSE, { id: ids[1], note: 'Read and done' });
    expect(await of(siteId)).toEqual([]);
  });

  it('opens, mails and closes with no word of a report, and no log line has one', async () => {
    const mark = `m${newId().slice(-12)}`;
    const siteId = newId();
    const own = { siteId, text: `text-${mark}`, email: `${mark}@visitor.example.test` };
    const ids = [await report(own), await report(own), await report(own)];
    const lines: unknown[] = [];
    for (const name of ['log', 'info', 'warn', 'error'] as const) {
      vi.spyOn(console, name).mockImplementation((...given) => void lines.push(given));
    }
    const mails: unknown[] = [];
    const evaluate = () =>
      evaluateRules({
        rules: [SITES_REPORTED_RULE],
        now: new Date(),
        tenantIds: [t.tenantId],
        deps: {
          send: (async (...given: unknown[]) => void mails.push(given)) as never,
          env: { ALERT_EMAILS: 'staff@example.test' },
        },
      });
    await evaluate();
    const alerts = () =>
      platformSql('select * from platform.alerts where key = $1', [
        `sites_reported:${t.tenantId}:${siteId}`,
      ]);
    expect(await alerts()).toMatchObject([
      {
        severity: 'critical',
        params: { tenantId: t.tenantId, siteId, count: 3 },
        resolved_at: null,
      },
    ]);
    expect(mails.length).toBeGreaterThan(0);
    for (const id of ids) await answer(manager, REPORTS_CLOSE, { id, note: 'Read and done' });
    await evaluate();
    expect((await alerts())[0]?.resolved_at).not.toBeNull();
    expect(JSON.stringify([lines, mails, await alerts()])).not.toContain(mark);
    const params = { tenantId: t.tenantId, siteId, count: 3 };
    const words = alertText('sites_reported', params);
    expect(words.body).toContain('3 reports of different senders are open');
    expect(JSON.stringify([words, alertEmailText])).not.toContain('{{');
  });
});

describe('the alarms about all websites', () => {
  /** An hour no other file of the run has numbers in; the rule is asked at a moment of it. */
  const slot = (n: number) => new Date(Date.UTC(2020, 0, 1 + n, 12));
  const put = (hour: Date, kind: SiteMeasureKind, count: number, siteId = newId()) =>
    platformSql(
      `insert into platform.site_measures (tenant_id, site_id, hour, kind, count)
       values ($1::uuid, $2::uuid, $3::timestamptz, $4, $5)`,
      [t.tenantId, siteId, hour.toISOString(), kind, count],
    );
  const ask = async (rule: typeof SITES_FAILING_RULE, hour: Date, minutes = 30) =>
    (await rule.evaluate({ now: new Date(hour.getTime() + minutes * 60_000) })).map((c) => [
      c.key,
      c.subjectId,
      c.params,
    ]);

  it('sites_failing: from 500 requests on, at 2 % errors or 10 % slow ones, and not just below', async () => {
    const [few, errors, slow, calm] = [slot(0), slot(2), slot(4), slot(6)];
    const siteId = newId();
    await put(few, 'requests', 499);
    await put(few, 'errors', 499);
    await put(few, 'slow', 499);
    expect(await ask(SITES_FAILING_RULE, few)).toEqual([]);

    await put(errors, 'requests', 300, siteId);
    await put(errors, 'requests', 200);
    await put(errors, 'errors', 6, siteId);
    await put(errors, 'errors', 4);
    expect(await ask(SITES_FAILING_RULE, errors)).toEqual([
      [
        'sites_failing',
        null,
        { requests: 500, errors: 10, errorsPercent: 2, slow: 0, slowPercent: 0, sites: 2 },
      ],
    ]);
    await put(slow, 'requests', 1_000, siteId);
    await put(slow, 'slow', 100, siteId);
    await put(slow, 'errors', 3, siteId);
    expect(await ask(SITES_FAILING_RULE, slow)).toEqual([
      [
        'sites_failing',
        null,
        { requests: 1_000, errors: 3, errorsPercent: 0.3, slow: 100, slowPercent: 10, sites: 1 },
      ],
    ]);
    await put(calm, 'requests', 1_000);
    await put(calm, 'errors', 19);
    await put(calm, 'slow', 99);
    expect(await ask(SITES_FAILING_RULE, calm)).toEqual([]);
  });

  it('sites_refusing at 1,000 refused, and not at 999', async () => {
    const [below, above] = [slot(8), slot(10)];
    await put(below, 'refused', 999);
    await put(above, 'refused', 999);
    await put(above, 'refused', 1);
    expect(await ask(SITES_REFUSING_RULE, below)).toEqual([]);
    expect(await ask(SITES_REFUSING_RULE, above)).toEqual([
      ['sites_refusing', null, { count: 1_000, sites: 2 }],
    ]);
  });

  it('sites_entries_failing at 20, and not at 19, with rows the function of the websites wrote', async () => {
    const siteId = newId();
    await nameSite(t.tenantId, siteId, `e${siteId.slice(-12)}.sites.example.test`);
    const hour = new Date(Math.floor(Date.now() / HOUR) * HOUR);
    const add = (count: number) =>
      platformApi('client').site_measures_add([
        {
          tenantId: t.tenantId,
          siteId,
          hour: hour.toISOString(),
          kind: 'failed_entries',
          count,
        },
      ]);
    /** Moves what was written to an hour of this file, where nobody else counts. */
    const moved = (to: Date) =>
      platformSql(
        `update platform.site_measures set hour = $3::timestamptz
          where tenant_id = $1::uuid and site_id = $2::uuid and hour > now() - interval '3 hours'`,
        [t.tenantId, siteId, to.toISOString()],
      );
    const [below, above] = [slot(12), slot(14)];
    expect(await add(19)).toBe(1);
    await moved(below);
    await add(19);
    await add(1);
    await moved(above);
    expect(await ask(SITES_ENTRIES_FAILING_RULE, below)).toEqual([]);
    expect(await ask(SITES_ENTRIES_FAILING_RULE, above)).toEqual([
      ['sites_entries_failing', null, { count: 20, sites: 1 }],
    ]);
  });

  it('look back 60 minutes: of the hour before, the part that is still within them', async () => {
    const hour = slot(16);
    await put(hour, 'refused', 1_200);
    expect(await ask(SITES_REFUSING_RULE, hour, 0)).toHaveLength(1);
    expect(await ask(SITES_REFUSING_RULE, hour, 59)).toHaveLength(1);
    // Ten minutes into the next hour five sixths of it count, and then less.
    expect(await ask(SITES_REFUSING_RULE, hour, 70)).toEqual([
      ['sites_refusing', null, { count: 1_000, sites: 1 }],
    ]);
    expect(await ask(SITES_REFUSING_RULE, hour, 71)).toEqual([]);
    expect(await ask(SITES_REFUSING_RULE, hour, 120)).toEqual([]);
  });

  it('name no company and no website', () => {
    for (const rule of [SITES_FAILING_RULE, SITES_REFUSING_RULE, SITES_ENTRIES_FAILING_RULE]) {
      expect(rule).toMatchObject({
        severity: 'warning',
        subjectKind: 'platform',
        everySeconds: 300,
      });
      expect(Object.keys(rule.params)).not.toContain('tenantId');
      expect(Object.values(rule.params).every((k) => k === 'count' || k === 'number')).toBe(true);
    }
  });
});

describe('the numbers of one website', () => {
  it('stand on its page: the last 24 hours, and zero where nothing was counted', async () => {
    const siteId = await emptySite(t);
    const get = async () =>
      (await answer<StaffSiteDetail>(reader, GET, { tenantId: t.tenantId, siteId })).measures;
    const none = { hours: 24, requests: 0, errors: 0, slow: 0, refused: 0, failedEntries: 0 };
    expect(await get()).toEqual(none);
    await platformSql(
      `insert into platform.site_measures (tenant_id, site_id, hour, kind, count)
       select $1::uuid, $2::uuid, date_trunc('hour', now()) - make_interval(hours => h), k, n
         from (values (0, 'requests', 7), (23, 'requests', 5), (24, 'requests', 1000),
                      (1, 'errors', 2), (1, 'failed_entries', 3)) as v (h, k, n)`,
      [t.tenantId, siteId],
    );
    expect(await get()).toEqual({ ...none, requests: 12, errors: 2, failedEntries: 3 });
  });
});

describe('the cleaning', () => {
  /** Runs `work` where the clock of the database stands still and no other tick sees the rows. */
  async function still<T>(work: (tx: SqlRunner) => Promise<T>): Promise<T> {
    const undone = new Error('undone');
    let result: T | undefined;
    await authDb('admin')
      .transaction(async (tx) => {
        result = await work(tx);
        throw undone;
      })
      .catch((error: unknown) => {
        if (error !== undone) throw error;
      });
    return result as T;
  }
  const tick = (over: Partial<FleetContext> = {}): FleetContext => ({
    now: new Date(),
    left: () => 60_000,
    cursorPrefix: 'test',
    ...over,
  });
  const ago = (text: string, seconds: number) =>
    `now() - interval '${text}' + interval '${seconds} seconds'`;
  const rows = (tx: SqlRunner, ids: readonly string[]) =>
    tx.query<{ id: string; email: string | null }>(
      'select id::text as id, email from platform.site_reports where id = any($1::uuid[])',
      [ids],
    );

  it('empties an e-mail address after 90 days, and deletes every report after 24 months', async () => {
    await still(async (tx) => {
      const email = 'visitor@example.test';
      const make = (at: string, state: 'open' | 'done' = 'open') =>
        report({ at, state, email }, tx);
      const young = await make(ago('90 days', 1));
      const old = await make(ago('90 days', -1));
      const kept = await make(ago('24 months', 1));
      const keptDone = await make(ago('24 months', 1), 'done');
      const gone = [
        await make(ago('24 months', -1)),
        await make(ago('24 months', -1), 'done'),
        await report({ at: ago('24 months', -1), tenantId: other.tenantId }, tx),
      ];
      const part = sitesPart({ db: tx });
      expect(await part.run(tick())).toMatchObject({ ran: true });
      const left = new Map(
        (await rows(tx, [young, old, kept, keptDone, ...gone])).map((r) => [r.id, r.email]),
      );
      expect(Object.fromEntries(left)).toEqual({
        [young]: email,
        [old]: null,
        [kept]: null,
        [keptDone]: null,
      });
      // Done for today: a second tick changes nothing, and the next day looks again.
      const late = await make(ago('90 days', -1));
      expect(await part.run(tick())).toEqual({ ran: false, units: 0 });
      expect((await rows(tx, [late]))[0]?.email).toBe(email);
      await part.run(tick({ now: new Date(Date.now() + 24 * HOUR) }));
      expect((await rows(tx, [late]))[0]?.email).toBeNull();
    });
  });

  it('deletes numbers after 72 hours, every hour', async () => {
    await still(async (tx) => {
      const siteId = newId();
      const put = (at: string) =>
        tx.query(
          `insert into platform.site_measures (tenant_id, site_id, hour, kind, count)
           values ($1::uuid, $2::uuid, ${at}, 'requests', 1)`,
          [t.tenantId, siteId],
        );
      const left = async () =>
        (
          await tx.query<{ n: number }>(
            'select count(*)::int as n from platform.site_measures where site_id = $1::uuid',
            [siteId],
          )
        )[0]?.n;
      const part = sitesPart({ db: tx });
      const now = new Date(Date.UTC(2027, 5, 1, 10, 59));
      await put(ago('72 hours', 1));
      await put(ago('72 hours', -1));
      await part.run(tick({ now }));
      expect(await left()).toBe(1);
      await put(ago('72 hours', -2));
      expect(await part.run(tick({ now }))).toEqual({ ran: false, units: 0 });
      await part.run(tick({ now: new Date(now.getTime() + 60_000) }));
      expect(await left()).toBe(1);
    });
  });

  it('5,000 rows go in batches over many ticks: one that is out of time or killed goes on', async () => {
    await still(async (tx) => {
      const siteId = newId();
      await tx.query(
        `insert into platform.site_reports
           (id, command_id, tenant_id, site_id, version_id, private, page, reason, text, email,
            suspect, new_sender, at)
         select gen_random_uuid(), gen_random_uuid(), $1::uuid, $2::uuid, gen_random_uuid(), false,
                'home', 'other', 'x', case when i % 2 = 0 then 'a@example.test' end, false, false,
                now() - make_interval(months => 24 + i % 3, secs => 1)
           from generate_series(1, 5000) i`,
        [t.tenantId, siteId],
      );
      const left = async () =>
        (
          await tx.query<{ n: number }>(
            'select count(*)::int as n from platform.site_reports where site_id = $1::uuid',
            [siteId],
          )
        )[0]?.n;
      const short = tick({ left: () => 0 });
      // Every tick without time still does one batch, and says that it stopped.
      expect(await sitesPart({ db: tx, batch: 700 }).run(short)).toMatchObject({
        ran: true,
        units: 700,
        detail: { stopped: 'budget' },
      });
      expect(await left()).toBe(4_300);
      // Killed at its second statement: what is done is done, and the day is not.
      let asked = 0;
      const killed: SqlRunner = {
        ...tx,
        query: (async (text: string, params?: unknown[]) => {
          if (text.startsWith('with gone') && ++asked === 2) throw new Error('killed');
          return tx.query(text, params as never);
        }) as SqlRunner['query'],
      };
      await expect(sitesPart({ db: killed, batch: 700 }).run(tick())).rejects.toThrow('killed');
      expect(await left()).toBe(3_600);
      const last = await sitesPart({ db: tx, batch: 700 }).run(tick());
      expect(last.detail).not.toHaveProperty('stopped');
      expect(await left()).toBe(0);
      expect(await sitesPart({ db: tx, batch: 700 }).run(tick())).toEqual({ ran: false, units: 0 });
    });
  }, 30_000);

  it('a report that is worked off at the same moment is not in the way', async () => {
    const id = await report({ at: ago('24 months', -60) });
    await authDb('admin').transaction(async (tx) => {
      await closeSiteReport(tx, { id, note: 'Held', staffId: newId() });
      // Another connection: it passes the held row by and does not wait.
      const started = performance.now();
      await sitesPart().run(tick({ cursorPrefix: `test-${newId()}` }));
      expect(performance.now() - started).toBeLessThan(5_000);
    });
    const prefix = `test-${newId()}`;
    await sitesPart().run(tick({ cursorPrefix: prefix }));
    expect(await rows(authDb('admin'), [id])).toEqual([]);
    await platformSql(`delete from platform.job_cursors where name like 'test-%'`);
  });
});
