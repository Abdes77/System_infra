// `screens.share` (step TAS5S10r) through the API, as signed-in members of a CRM workspace: what is
// stored, that it is only what the sender may see now, every refusal with nothing stored behind it,
// and who may call. No job runs here: of a mail the queued event is looked at.

import { format } from 'node:util';
import type { ScreenDoc } from '@erp/api-contract/screen';
import type { BlockNode, ConfigObject } from '@erp/config';
import { getDraft } from '@erp/config/server';
import { AUDIT_LOG_SOURCE, type Json, OUTBOX_SOURCE, registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { samlTestCredentials } from '../../../../tools/idp-mock/saml.mjs';
import { createSsoSession, createSupportSession } from '../../src/auth/index.ts';
import { PREVIEW_HEADER } from '../../src/context.ts';
import { addressHash } from '../../src/email/hash.ts';
import { envelopeOf } from '../../src/middleware/report.ts';
import { SCREENS_SHARE_REFUSALS } from '../../src/procedures/screens-shared.ts';
import { screenTypeIds } from '../../src/share/screen-types.ts';
import { SCREENS_SHARE_SEND_JOB } from '../../src/share/store.ts';
import { saveSsoConnection } from '../../src/sso/connections.ts';
import { testApp } from '../../src/testing.ts';
import { keyFor, v1 } from '../api-keys/support.ts';
import { unique } from '../auth/support.ts';
import { redeemedSupportHandoff } from '../notifications/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { inTenant } from '../print/support.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { auditOf, screenBlock as block, commandsOf, eventsOf, sharesOf } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const CLOSE = objectOf('field', 'expected_close', DEAL).id;
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;

const role = (id: string, key: string, rules: Record<string, unknown>) =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules },
  }) as ConfigObject;
const allow = { allow: true };
const noExport = { read: allow, actions: { export: { allow: false } } };
const won = { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } } };
/** Read every deal; export none, the won ones, or none but every company. */
const ROLE = { none: newId(), won: newId(), companies: newId() };
const roles = [
  role(ROLE.none, 'x_share_none', { [DEAL]: noExport }),
  role(ROLE.won, 'x_share_won', {
    [DEAL]: { read: allow, actions: { export: { allow: true, when: won } } },
  }),
  role(ROLE.companies, 'x_share_companies', { [DEAL]: noExport, [COMPANY]: { read: allow } }),
];

const SHARING = { 'assistant.share': true, 'assistant.screens': true };
let ws: Workspace;
/** A workspace whose data may not leave as a file. */
let closed: Workspace;
/** Whose features a test switches. */
let switched: Workspace;
/** A role that is changed counts at the next call. */
const newApp = () => testApp({ roles: createRoleCache({ ttlMs: 0 }) });
const app = newApp();

beforeAll(async () => {
  [ws, closed, switched] = [
    await crmWorkspace('standard', roles),
    await crmWorkspace(),
    await crmWorkspace(),
  ];
  const more = { 'records.csv': true, 'api.keys': true, 'signin.sso': true };
  await overrideFeatures(ws.tenantId, { ...SHARING, ...more });
  await overrideFeatures(closed.tenantId, {
    ...SHARING,
    'records.csv': false,
    'reports.export': false,
  });
}, 240_000);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// ---------- screens ----------

const screenOf = (...children: BlockNode[]): ScreenDoc => ({
  format: 1,
  title: 'The name the assistant gave',
  root: block('text', { text: { en: 'Overview' } }, { children }),
});
const list = (more: Record<string, unknown> = {}) =>
  block('list', { typeId: DEAL, columns: [{ field: NAME }], ...more });
const count = (typeId: string, more: Record<string, unknown> = {}) =>
  block('figure', { typeId, measure: { fn: 'count' }, ...more });
const where = (op: string, field: string, value: unknown) => ({
  v: 1,
  root: { op, left: { field }, right: { value } },
});
const deals = () => screenOf(list(), count(DEAL));

// ---------- calls ----------

interface Session {
  session: { cookie: string };
}
interface Issue {
  path: string;
  code: string;
}
interface Answer {
  status: number;
  data: { id: string; path: string | null; state: string } & {
    code?: string;
    data?: { issues: Issue[] };
  };
  text: string;
}
/** Every `VALIDATION` issue this file was answered with, its place in a list or a screen as `*`. */
const met = new Set<string>();

interface CallOptions {
  headers?: Record<string, string>;
  on?: Workspace;
  through?: ReturnType<typeof testApp>;
}
/** Calls `screens.share`: a link of `deals()` unless `input` says otherwise. */
async function share(
  as: Session | null,
  input: Record<string, unknown> = {},
  { headers = {}, on = ws, through = app }: CallOptions = {},
): Promise<Answer> {
  const json = { screen: deals(), to: 'link', kind: 'link', commandId: newId(), ...input };
  const res = await through.fetch(
    new Request(`https://${on.host}/api/rpc/screens/share`, {
      method: 'POST',
      headers: {
        origin: `https://${on.host}`,
        ...(as ? { cookie: as.session.cookie } : {}),
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ json }),
    }),
  );
  const text = await res.text();
  const { json: data } = JSON.parse(text) as { json: Answer['data'] };
  if (data.code === 'VALIDATION') {
    for (const { path, code } of data.data?.issues ?? []) {
      met.add(`${path.replace(/^(screen|emails)\..+$/, '$1.*')} ${code}`);
    }
  }
  return { status: res.status, data, text };
}
const MAIL = { to: 'email', emails: ['ann@mail.test'] };
const COPY = { ...MAIL, kind: 'copy' };

/** What a refused call must leave as it was: the shares, the outbox and the audit log. */
const written = async (w: Workspace) => {
  const [n] = await inTenant<Record<string, number>>(
    w.tenantId,
    `select (select count(*)::int from tenant.shared_screens where tenant_id = $1::uuid) as shares,
            (select count(*)::int from ${OUTBOX_SOURCE} o where tenant_id = $1::uuid
                and (payload ? 'shareId' or payload::text like '%screens.share%')) as events,
            (select count(*)::int from ${AUDIT_LOG_SOURCE} a where tenant_id = $1::uuid
                and action like 'screen.share%') as audits,
            (select count(*)::int from tenant.command_log where tenant_id = $1::uuid
                and action = 'screen.share') as commands`,
    [w.tenantId],
  );
  return n;
};
/** Runs a call that must be refused; nothing may be stored by it. */
async function refused(call: () => Promise<Answer>, status: number, code: string, on = ws) {
  const before = await written(on);
  const answer = await call();
  expect(answer.status, answer.text).toBe(status);
  expect(answer.data.code).toBe(code);
  expect(await written(on)).toEqual(before);
  return answer;
}
/** The issues of a `VALIDATION` refusal. */
const issuesOf = async (
  as: Session,
  input: Record<string, unknown>,
  options: CallOptions = {},
): Promise<Issue[]> => {
  const answer = await refused(() => share(as, input, options), 422, 'VALIDATION', options.on);
  return answer.data.data?.issues ?? [];
};
const only = (path: string, code: string) => [{ path, code }];

/** The row a call stored. */
async function stored(answer: Answer, userId: string, on = ws) {
  expect(answer.status, answer.text).toBe(200);
  const row = (await sharesOf(on.tenantId, userId)).find((r) => r.id === answer.data.id);
  if (!row) throw new Error('the share is not stored');
  return row;
}
const hold = (userId: string, roleId: string) =>
  setUserRoles(ws.db, { userId: null, staffId: null, requestId: 'share-test' }, userId, [roleId]);
const permissionsVersionOf = async (as: Session) =>
  ((await app.as(as.session, ws.host).call('me.get')).data as { permissionsVersion: number })
    .permissionsVersion;
const topicsOf = async (id: string) => (await eventsOf(ws.tenantId, id)).map((e) => e.topic);
/** The mails queued: outbox entries of the send job for a share. */
const sendsOf = (id: string) =>
  inTenant<{ payload: Json }>(
    ws.tenantId,
    `select payload from ${OUTBOX_SOURCE} o where tenant_id = $1::uuid
        and row_to_json(o)::text like $2 and row_to_json(o)::text like $3`,
    [ws.tenantId, `%${SCREENS_SHARE_SEND_JOB}%`, `%${id}%`],
  );

describe('screens.share', () => {
  it('keeps a link: the row, the audit row and one event, and no mail', async () => {
    const { admin } = ws.members;
    const screen = deals();
    const made = await share(admin, {
      screen,
      title: '  Our deals  ',
      lang: 'ar-XB',
      timeZone: 'europe/paris',
    });
    const row = await stored(made, admin.userId);
    expect(made.data).toEqual({ id: row.id, path: `/shared/${row.id}`, state: 'ready' });
    expect(row).toMatchObject({
      kind: 'link',
      title: 'Our deals',
      note: null,
      permissions_version: null,
      lang: 'ar-XB',
      time_zone: 'Europe/Paris',
      state: 'ready',
      recipients: [],
    });
    expect(await auditOf(ws.tenantId, row.id)).toEqual([
      {
        action: 'screen.share',
        object_kind: 'shared_screen',
        object_id: row.id,
        actor: admin.userId,
        detail: {
          shareId: row.id,
          kind: 'link',
          typeIds: [DEAL],
          addresses: 0,
          domains: [],
          hashes: [],
        },
      },
    ]);
    expect(await eventsOf(ws.tenantId, row.id)).toEqual([
      { topic: 'screen.share', payload: { shareId: row.id } },
    ]);
    expect(await sendsOf(row.id)).toEqual([]);
  });

  it('stores the checked screen: new ids and not its own title', async () => {
    const { admin } = ws.members;
    const screen = deals();
    const row = await stored(await share(admin, { screen }), admin.userId);
    const kept = row.screen as unknown as ScreenDoc;
    expect(kept.title).toBe('');
    expect(row.title).toBeNull();
    expect(JSON.stringify(row)).not.toContain(screen.title);
    const nodes = (s: ScreenDoc) => [s.root, ...(s.root.children ?? [])];
    expect(nodes(kept).map(({ type, settings }) => ({ type, settings }))).toEqual(
      nodes(screen).map(({ type, settings }) => ({ type, settings })),
    );
    for (const { id } of nodes(screen)) expect(JSON.stringify(kept)).not.toContain(id);
  });

  it('mails a link: queued with its addresses, and still a link', async () => {
    const { admin } = ws.members;
    const made = await share(admin, {
      ...MAIL,
      emails: [' Ann@mail.test ', 'ann@MAIL.test', 'bob@other.test'],
      note: 'Look at this',
    });
    const row = await stored(made, admin.userId);
    expect(made.data).toEqual({ id: row.id, path: `/shared/${row.id}`, state: 'queued' });
    expect(row).toMatchObject({
      kind: 'link',
      note: 'Look at this',
      permissions_version: null,
      state: 'queued',
      lang: 'en',
      time_zone: 'UTC',
    });
    expect(row.recipients).toEqual([
      { n: 1, address: 'Ann@mail.test', state: 'queued' },
      { n: 2, address: 'bob@other.test', state: 'queued' },
    ]);
    expect(await topicsOf(row.id)).toContain('screen.share');
    expect(await sendsOf(row.id)).toHaveLength(1);
    const [audit] = await auditOf(ws.tenantId, row.id);
    expect(audit?.detail).toMatchObject({ kind: 'link', addresses: 2 });
  });

  it('mails a copy: no path, the version of the rights, and hashes in the audit row', async () => {
    const { admin } = ws.members;
    const made = await share(admin, { ...COPY, screen: screenOf(count(DEAL), count(COMPANY)) });
    const row = await stored(made, admin.userId);
    expect(made.data).toEqual({ id: row.id, path: null, state: 'queued' });
    expect(row).toMatchObject({
      kind: 'copy',
      state: 'queued',
      permissions_version: await permissionsVersionOf(admin),
    });
    expect(await sendsOf(row.id)).toHaveLength(1);
    const [audit, ...more] = await auditOf(ws.tenantId, row.id);
    expect(more).toEqual([]);
    expect(audit?.detail).toEqual({
      shareId: row.id,
      kind: 'copy',
      typeIds: [COMPANY, DEAL].sort(),
      addresses: 1,
      domains: ['mail.test'],
      hashes: [addressHash(ws.tenantId, 'ann@mail.test')],
    });
  });

  it('names the record types of a screen wherever they stand, each once', () => {
    const tab = (id: string) => ({ id, label: { en: id } });
    const ids = Array.from({ length: 4 }, () => newId()).sort();
    const [a, b, c, d] = ids as [string, string, string, string];
    const source = (typeId: string) => ({ typeId, startFieldId: 'createdAt' });
    const root = block(
      'tabs',
      { tabs: [tab('one'), tab('two')], variable: 't' },
      {
        slots: {
          one: [block('calendar', { sources: [source(d), source(a), source(d)] })],
          two: [block('text', { text: { en: c } }, { children: [count(b), count(a)] })],
        },
      },
    );
    // The id in the text is a text.
    expect(screenTypeIds({ root })).toEqual([a, b, d]);
    expect(screenTypeIds(screenOf())).toEqual([]);
  });

  it.each([
    ['a column', (field: string) => list({ columns: [{ field: NAME }, { field }] })],
    ['the order', (field: string) => list({ sort: [{ field, dir: 'desc' }] })],
    [
      'a filter',
      (field: string) => list({ filter: where('gt', field, { amount: 100, currency: 'EUR' }) }),
    ],
  ])('refuses a hidden field as %s like an invented one', async (_, using) => {
    const { admin, limited } = ws.members;
    const hidden = await issuesOf(limited, { screen: screenOf(using(AMOUNT)) });
    const invented = await issuesOf(limited, { screen: screenOf(using(newId())) });
    expect(hidden).toHaveLength(1);
    expect(hidden[0]?.code).toBe('not_available');
    expect(hidden[0]?.path).toMatch(/^screen\.root\.children\.0\.settings\./);
    expect(invented).toEqual(hidden);
    // The same screen of somebody who sees the field is taken.
    await stored(await share(admin, { screen: screenOf(using(AMOUNT)) }), admin.userId);
  });

  it('refuses a record type the sender may not read like an invented one', async () => {
    const { limited } = ws.members;
    const hidden = await issuesOf(limited, { screen: screenOf(count(COMPANY)) });
    expect(hidden).toEqual(only('screen.root.children.0.settings.typeId', 'not_available'));
    expect(await issuesOf(limited, { screen: screenOf(count(newId())) })).toEqual(hidden);
  });

  it('refuses an unpublished field, and every share from a preview', async () => {
    const { admin, sales } = ws.members;
    const DRAFT = newId();
    const draft = await getDraft(ws.db);
    const added = await app.as(admin.session, ws.host).call('builder.draftApply', {
      expectedRev: draft?.rev,
      ops: [
        {
          op: 'add',
          object: {
            id: DRAFT,
            kind: 'field',
            key: 'x_only_drafted',
            body: { typeId: DEAL, type: 'text', name: { en: 'Only drafted' }, order: 90 },
          },
        },
      ],
    });
    expect(added.status, JSON.stringify(added.data)).toBe(200);
    const using = (field: string) => ({ screen: screenOf(list({ columns: [{ field }] })) });
    const issues = await issuesOf(admin, using(DRAFT));
    expect(issues).toEqual(
      only('screen.root.children.0.settings.columns.0.field', 'not_available'),
    );
    expect(await issuesOf(admin, using(newId()))).toEqual(issues);
    for (const mode of ['1', 'live']) {
      const headers = { [PREVIEW_HEADER]: mode };
      for (const input of [using(DRAFT), {}, COPY]) {
        expect(await issuesOf(admin, input, { headers })).toEqual(only('screen', 'share_preview'));
      }
    }
    // The header of somebody who may not preview asks for nothing.
    const own = await share(sales, {}, { headers: { [PREVIEW_HEADER]: '1' } });
    await stored(own, sales.userId);
  });

  it('refuses members that do not go together', async () => {
    const { admin } = ws.members;
    expect(await issuesOf(admin, { kind: 'copy' })).toEqual(only('kind', 'invalid'));
    expect(await issuesOf(admin, { emails: ['a@mail.test'] })).toEqual(
      only('emails', 'not_allowed'),
    );
    expect(await issuesOf(admin, { note: 'Hello' })).toEqual(only('note', 'not_allowed'));
    expect(await issuesOf(admin, { ...COPY, to: 'link', note: 'Hello' })).toEqual([
      { path: 'kind', code: 'invalid' },
      { path: 'emails', code: 'not_allowed' },
      { path: 'note', code: 'not_allowed' },
    ]);
    expect(await issuesOf(admin, { to: 'email' })).toEqual(only('emails', 'required'));
  });

  it('refuses an address that is none, by its place', async () => {
    const { admin } = ws.members;
    const emails = ['good@mail.test', 'Ann <ann@mail.test>', 'a\ud800@mail.test', 'a\0@mail.test'];
    expect(await issuesOf(admin, { ...MAIL, emails })).toEqual(
      [1, 2, 3].map((i) => ({ path: `emails.${i}`, code: 'invalid' })),
    );
  });

  it('takes the language of a catalog, else English, and refuses an unknown time zone', async () => {
    const { admin } = ws.members;
    const row = await stored(await share(admin, { lang: 'xx\0' }), admin.userId);
    expect(row.lang).toBe('en');
    for (const timeZone of ['Mars/Olympus', '', 'UTC\0']) {
      expect(await issuesOf(admin, { timeZone })).toEqual(only('timeZone', 'invalid'));
    }
  });

  it('refuses a copy where data may not leave as a file or no renderer is set, never a link', async () => {
    const m = closed.members.admin;
    expect(await issuesOf(m, COPY, { on: closed })).toEqual(only('kind', 'share_no_export'));
    await stored(await share(m, MAIL, { on: closed }), m.userId, closed);

    const { admin } = ws.members;
    vi.stubEnv('PDF_RENDERER_URL', 'no address');
    expect(await issuesOf(admin, COPY)).toEqual(only('kind', 'share_unavailable'));
    await stored(await share(admin, MAIL), admin.userId);
  });

  it('refuses a copy of what the sender reads and may not export; a link of it is taken', async () => {
    const { viewer } = ws.members;
    await hold(viewer.userId, ROLE.none);
    const screen = deals();
    expect(await issuesOf(viewer, { ...COPY, screen })).toEqual(only('kind', 'share_no_export'));
    await stored(await share(viewer, { ...MAIL, screen }), viewer.userId);
    // A screen that names no record type holds nothing to export.
    await stored(await share(viewer, { ...COPY, screen: screenOf() }), viewer.userId);
  });

  it('takes a copy of a sender who may export the won deals only', async () => {
    const { viewer } = ws.members;
    await hold(viewer.userId, ROLE.won);
    const row = await stored(await share(viewer, COPY), viewer.userId);
    expect(row.kind).toBe('copy');
  });

  it('takes a copy of two types of which the sender may export one', async () => {
    const { viewer } = ws.members;
    await hold(viewer.userId, ROLE.companies);
    const companies = block('list', { typeId: COMPANY, columns: [{ field: COMPANY_NAME }] });
    const both = { ...COPY, screen: screenOf(list(), companies) };
    const row = await stored(await share(viewer, both), viewer.userId);
    expect(row.kind).toBe('copy');
    expect(await issuesOf(viewer, COPY)).toEqual(only('kind', 'share_no_export'));
  });

  it('refuses a screen that is not one of the parts a screen may have, by place and code', async () => {
    const { admin } = ws.members;
    const at = 'screen.root.children.0';
    const cases: [BlockNode, string, string][] = [
      [block('form', { typeId: DEAL }), at, 'block'],
      [{ ...list(), children: [count(DEAL)] }, `${at}.children`, 'slots'],
      [list({ pageSize: 'many' }), `${at}.settings.pageSize`, 'settings'],
      [list({ filter: { v: 1, root: { op: 'no' } } }), `${at}.settings.filter`, 'filter'],
      [
        count(DEAL, { measure: { fn: 'sum', field: NAME } }),
        `${at}.settings.measure.field`,
        'field_type',
      ],
    ];
    for (const [node, path, code] of cases) {
      expect(await issuesOf(admin, { screen: screenOf(node) }), code).toEqual(only(path, code));
    }
  });

  it('refuses a filter with a date of the year 0000', async () => {
    const { admin } = ws.members;
    const using = (day: string) => ({
      screen: screenOf(list({ filter: where('eq', CLOSE, day) })),
    });
    expect(await issuesOf(admin, using('0000-01-01'))).toEqual(
      only('screen.root.children.0.settings.filter', 'filter'),
    );
    await stored(await share(admin, using('2026-01-01')), admin.userId);
  });

  it('refuses a zero character and half a surrogate pair in a text, a caption or a filter', async () => {
    const { admin } = ws.members;
    for (const bad of ['a\0b', 'a\ud83d', '\ude00b']) {
      for (const node of [
        block('text', { text: { en: bad } }),
        count(DEAL, { label: { en: bad } }),
        list({ filter: where('contains', NAME, bad) }),
      ]) {
        const issues = await issuesOf(admin, { ...MAIL, screen: screenOf(node) });
        expect(issues, node.type).toEqual(only('screen', 'shape'));
      }
    }
    // A whole pair is a character like any other.
    const whole = screenOf(block('text', { text: { en: 'a\u{1f600}b' } }));
    const row = await stored(await share(admin, { screen: whole }), admin.userId);
    expect(JSON.stringify(row.screen)).toContain('a\u{1f600}b');
  });

  it('takes what cannot be seen or stored out of the title and the note', async () => {
    const { admin } = ws.members;
    const row = await stored(
      await share(admin, {
        ...MAIL,
        title: ' \0Our \u202edeals\ud83d\u2066 \u{1f600}, see https://mail.test/a \u0085',
        note: '\r\nOne\0\u200f\r\n\r\ntwo\ude00\rthree https://mail.test/b\n ',
      }),
      admin.userId,
    );
    expect(row.title).toBe('Our deals \u{1f600}, see https://mail.test/a');
    expect(row.note).toBe('One\n\ntwo\nthree https://mail.test/b');
    const empty = await share(admin, { ...MAIL, title: ' \0\u202e ', note: '\n\ud83d\n' });
    expect(await stored(empty, admin.userId)).toMatchObject({ title: null, note: null });
  });

  it('stores a title and a note of nothing to see as null, and an emoji whole', async () => {
    const { admin } = ws.members;
    const unseen = '\u200b \u200d\u2060\ufeff\u00ad';
    const empty = await share(admin, {
      ...MAIL,
      title: unseen,
      note: `\u200b\n \u2060\n${unseen}`,
    });
    expect(await stored(empty, admin.userId)).toMatchObject({ title: null, note: null });
    const family = '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}';
    const whole = await share(admin, { ...MAIL, title: family, note: family });
    expect(await stored(whole, admin.userId)).toMatchObject({ title: family, note: family });
  });

  it('refuses what is no screen or too large, without a word of the input', async () => {
    const { admin } = ws.members;
    const MARK = 'zebrafish';
    const thirteen = screenOf(...Array.from({ length: 12 }, () => list()));
    for (const input of [
      { screen: { [MARK]: MARK } },
      { screen: { ...deals(), title: MARK.repeat(5_000) } },
      { screen: thirteen },
      { title: MARK.repeat(20) },
      { note: MARK.repeat(60), ...MAIL },
      { to: MARK },
      { ...MAIL, emails: [] },
      { ...MAIL, emails: Array.from({ length: 6 }, (_, i) => `${MARK}${i}@mail.test`) },
    ]) {
      const answer = await refused(() => share(admin, input), 400, 'BAD_REQUEST');
      expect(answer.text).not.toContain(MARK);
    }
    // A member beside the known ones is dropped, and nothing says so.
    const dropped = await share(admin, { [MARK]: MARK });
    expect(JSON.stringify(await stored(dropped, admin.userId))).not.toContain(MARK);
    expect(dropped.text).not.toContain(MARK);
  });

  it('refuses a screen that is too large once it has the ids made here', async () => {
    const { admin } = ws.members;
    const tabs = (text: string): ScreenDoc => ({
      format: 1,
      title: '',
      root: block(
        'tabs',
        { tabs: [{ id: 'a', label: { en: 'A' } }], variable: 't' },
        { slots: { a: Array.from({ length: 11 }, () => block('text', { text: { en: text } })) } },
      ),
    });
    const LIMIT = 32_768;
    const size = (screen: ScreenDoc) => JSON.stringify(screen).length;
    const largest = tabs('x'.repeat(Math.floor((LIMIT - size(tabs(''))) / 11)));
    expect(size(largest)).toBeGreaterThan(LIMIT - 12);
    expect(await issuesOf(admin, { screen: largest })).toEqual(only('screen', 'too_large'));
  });

  it('answers a repeat with the first share, whatever else it says and wherever the mails are', async () => {
    const { admin } = ws.members;
    const commandId = newId();
    const first = await share(admin, { ...MAIL, commandId, title: 'First' });
    const row = await stored(first, admin.userId);
    await inTenant(
      ws.tenantId,
      `update tenant.shared_screens set state = 'done', sent_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, row.id],
    );
    const before = await written(ws);
    const again = await share(admin, {
      to: 'email',
      emails: ['other@mail.test'],
      commandId,
      title: 'Second',
      screen: screenOf(count(COMPANY)),
    });
    expect(again.status, again.text).toBe(200);
    expect(again.data).toEqual(first.data);
    expect(await written(ws)).toEqual(before);
    expect((await stored(again, admin.userId)).title).toBe('First');
  });

  it('refuses a command id that is none, or was used for something else', async () => {
    const { admin, sales } = ws.members;
    expect(await issuesOf(admin, { commandId: 'again' })).toEqual(
      only('commandId', 'invalid_format'),
    );
    const commandId = newId();
    await stored(await share(admin, { commandId }), admin.userId);
    for (const [as, input] of [
      [admin, MAIL],
      [admin, COPY],
      [sales, {}],
    ] as const) {
      expect(await issuesOf(as, { ...input, commandId })).toEqual(only('commandId', 'key_reused'));
    }
  });

  it('refuses a repeat of a sender who lost the right since', async () => {
    const { mover } = ws;
    const amounts = { screen: screenOf(list({ columns: [{ field: AMOUNT }] })) };
    const copy = { ...COPY, commandId: newId() };
    const link = { ...amounts, commandId: newId() };
    await hold(mover.userId, ROLE.won);
    await stored(await share(mover, copy), mover.userId);
    await stored(await share(mover, link), mover.userId);
    await hold(mover.userId, ROLE.none);
    expect(await issuesOf(mover, copy)).toEqual(only('kind', 'share_no_export'));
    await hold(mover.userId, LIMITED_ROLE);
    expect((await issuesOf(mover, link))[0]?.code).toBe('not_available');
  });

  it('makes one share of ten equal commands at once', async () => {
    const { admin } = ws.members;
    const input = { ...MAIL, commandId: newId() };
    const answers = await Promise.all(Array.from({ length: 10 }, () => share(admin, input)));
    const row = await stored(answers[0] as Answer, admin.userId);
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    const rows = await sharesOf(ws.tenantId, admin.userId);
    expect(rows.filter((r) => r.command_id === input.commandId)).toHaveLength(1);
    expect(await auditOf(ws.tenantId, row.id)).toHaveLength(1);
    expect(await sendsOf(row.id)).toHaveLength(1);
    expect(await commandsOf(ws.tenantId, input.commandId)).toHaveLength(1);
  });

  it('refuses the 51st share of a day; a colleague still shares', async () => {
    const { sales, limited } = closed.members;
    await inTenant(
      closed.tenantId,
      `insert into tenant.shared_screens
         (tenant_id, id, owner_id, kind, screen, lang, state, command_id, created_at, expires_at)
       select $1::uuid, gen_random_uuid(), $2::uuid, 'link', '{}'::jsonb, 'en', 'ready',
              gen_random_uuid(), now(), now() + interval '90 days'
         from generate_series(1, 49)`,
      [closed.tenantId, sales.userId],
    );
    const on = { on: closed };
    await stored(await share(sales, {}, on), sales.userId, closed);
    for (const input of [{}, MAIL]) {
      expect(await issuesOf(sales, input, on)).toEqual(only('screen', 'share_day'));
    }
    await stored(await share(limited, {}, on), limited.userId, closed);
  });

  it('writes no title, note, address or word of the screen but in the row', async () => {
    const { admin } = ws.members;
    const MARK = `quokka${newId().slice(-6)}`;
    const lines: string[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        lines.push(format(...args));
      });
    }
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown) => {
        lines.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString());
        return true;
      }) as never);
    }
    console.log('the console is watched');
    process.stdout.write('the output is watched');
    const watched = testApp({
      reportError: async (error, { requestId }) => {
        lines.push(envelopeOf(error, requestId, 'https://key@sentry.example.test/1'));
      },
    });
    const screen = {
      ...screenOf(
        block('text', { text: { en: `${MARK} text` } }),
        count(DEAL, { label: { en: `${MARK} label` }, filter: where('contains', NAME, MARK) }),
      ),
      title: `${MARK} own`,
    };
    const input = {
      ...COPY,
      screen,
      title: `${MARK} title`,
      note: `${MARK} note`,
      emails: [`${MARK}@mail.test`],
    };
    const send = (sent: Record<string, unknown>) => share(admin, sent, { through: watched });
    const made = await send(input);
    const texts = [made.text];
    texts.push((await send({ ...input, emails: [`${MARK} @mail.test`] })).text);
    texts.push((await send({ ...input, to: 'link' })).text);
    texts.push(
      (await send({ ...input, screen: { ...screen, title: `${MARK}\0` } })).text,
      (await send({ ...input, screen: screenOf(list({ [MARK]: MARK })) })).text,
      (await send({ ...input, screen: { ...screen, [MARK]: MARK } })).text,
      (await send({ ...input, commandId: MARK })).text,
    );
    const stop = registerPreCommitCheck(async (change) => {
      if (change.action === 'screen.share') throw new Error('forced failure of a commit');
    });
    const failed = await send(input).finally(stop);
    vi.restoreAllMocks();
    expect(failed.status).toBe(500);
    texts.push(failed.text);

    const row = await stored(made, admin.userId);
    expect(JSON.stringify(row).split(MARK)).toHaveLength(7);
    // Every place is watched, the error report of the call that failed among them.
    for (const seen of ['the console is', 'the output is', 'forced failure of a commit']) {
      expect(lines.join('\n')).toContain(seen);
    }
    for (const line of [...lines, ...texts]) expect(line).not.toContain(MARK);
    const kept = await inTenant<{ text: string }>(
      ws.tenantId,
      `select row_to_json(a)::text as text from ${AUDIT_LOG_SOURCE} a where tenant_id = $1::uuid
       union all
       select row_to_json(o)::text from ${OUTBOX_SOURCE} o where tenant_id = $1::uuid
       union all
       select row_to_json(l)::text from tenant.command_log l where tenant_id = $1::uuid`,
      [ws.tenantId],
    );
    expect(kept.filter(({ text }) => text.includes(row.id)).length).toBeGreaterThanOrEqual(3);
    expect(kept.filter(({ text }) => text.includes(MARK))).toEqual([]);
  });

  it('is not there for an API key of a role that may do all', async () => {
    const { key } = await keyFor(ws, ROLE_IDS.admin);
    const input = { screen: deals(), ...MAIL, kind: 'link', commandId: newId() };
    // The key is good.
    expect((await v1(app, ws.host, key, 'records/list', { typeId: DEAL })).status).toBe(200);
    const before = await written(ws);
    const publicly = await v1(app, ws.host, key, 'screens/share', input);
    const unknown = await v1(app, ws.host, key, 'screens/nothing', input);
    expect(publicly.status).toBe(404);
    expect(publicly.body).toEqual(unknown.body);
    await refused(
      () => share(null, input, { headers: { authorization: `Bearer ${key}` } }),
      401,
      'UNAUTHENTICATED',
    );
    expect(await written(ws)).toEqual(before);
  });

  it('is there for a member who came in by company sign-on', async () => {
    const { sales } = ws.members;
    const connection = await saveSsoConnection(
      ws.db,
      { userId: null, staffId: null, requestId: 'share-test' },
      {
        protocol: 'saml',
        name: 'Company',
        status: 'active',
        saml: {
          entityId: `urn:${unique('idp')}`,
          ssoUrl: 'https://idp.test/saml',
          certificates: [samlTestCredentials().certificate],
        },
      },
      (ids) => [...ids],
    );
    const made = await createSsoSession(sales.userId, ws.tenantId, ws.host, connection);
    const as = { session: { cookie: made.setCookie.split(';')[0] as string } };
    const row = await stored(await share(as, COPY), sales.userId);
    expect(row).toMatchObject({ kind: 'copy', state: 'queued', owner_id: sales.userId });
    const [audit] = await auditOf(ws.tenantId, row.id);
    expect(audit?.actor).toBe(sales.userId);
  });

  it('is refused to a caller who is not signed in here and to a support session', async () => {
    await refused(() => share(null), 401, 'UNAUTHENTICATED');
    await refused(() => share(closed.members.admin), 401, 'UNAUTHENTICATED');
    const { admin } = ws.members;
    const handoff = await redeemedSupportHandoff(admin.userId, ws.tenantId);
    const support = await createSupportSession(
      admin.userId,
      ws.tenantId,
      handoff.id,
      handoff.staffId,
    );
    const as = { session: { cookie: support.setCookie.split(';')[0] as string } };
    await refused(() => share(as), 403, 'FORBIDDEN');
  });

  it('is not there without assistant.share, nor without assistant.screens', async () => {
    const { admin } = switched.members;
    for (const missing of Object.keys(SHARING)) {
      await overrideFeatures(switched.tenantId, { ...SHARING, [missing]: false });
      const on = { on: switched, through: newApp() };
      await refused(() => share(admin, {}, on), 404, 'NOT_FOUND', switched);
    }
    await overrideFeatures(switched.tenantId, SHARING);
    const made = await share(admin, {}, { on: switched, through: newApp() });
    await stored(made, admin.userId, switched);
  });

  // Last: it reads what the tests above were answered.
  it('gives every refusal of its list, and no other', () => {
    const listed = SCREENS_SHARE_REFUSALS.map(({ path, code }) => `${path} ${code}`);
    expect([...met].sort()).toEqual([...listed].sort());
  });
});
