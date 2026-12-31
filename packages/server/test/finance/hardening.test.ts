// The hardening pass of track T15K (step T15KS08, docs/design/part-15.md R1, 4.5 and D13): the tax
// setup and the VAT number checks attacked as a hostile member, another tenant and a failing
// outside service would. The changes of two companies all at once, more calls than the pool has
// connections, a VIES that hangs or lies, the day's cap, careless input, rows no procedure wrote,
// errors of the database, and what is left in the logs. The rules themselves are tested with their
// modules (tax, registrations, applier and vat .test.ts), the refusals in procedures.test.ts.
import { readdirSync, readFileSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { join, relative } from 'node:path';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { viesAdapter } from '../../src/adapters/vies.ts';
import { createRegistration, listRegistrations } from '../../src/finance/registrations.ts';
import {
  checkVatNumber,
  holdToCap,
  storedVatCheck,
  VAT_CHECKS_LIMIT_KEY,
} from '../../src/finance/vat.ts';
import * as server from '../../src/index.ts';
import { envelopeOf } from '../../src/middleware/report.ts';
import { createEntity, type EntityInput } from '../../src/money/entities.ts';
import { applyPack } from '../../src/packs/index.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  answer,
  crmWorkspace,
  type Member,
  ROLE_NAMES,
  type Workspace,
} from '../procedures/support.ts';
import { fresh, purgeTenants, putBack, useXaWith, xaCode } from './support.ts';

// Set before the static imports above run: every module of the server is loaded with it.
vi.hoisted(() => vi.stubEnv('VIES_SOURCE', 'nonsense'));
const sourceAtImport = process.env.VIES_SOURCE;

const VALID = 'DE123456788';
const V0 = '2026-12-21';
const V1 = '2027-01-01';

// ---------- a VIES of the file's own ----------

type ViesReply = (res: ServerResponse, asked: Record<string, string>) => void;
const vies = {
  server: undefined as unknown as Server,
  url: '',
  /** The bodies it was sent. */
  asked: [] as Record<string, string>[],
  reply: undefined as unknown as ViesReply,
};
const reply =
  (status: number, body: string | object, headers: Record<string, string> = {}): ViesReply =>
  (res) => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
/** A clear answer about the number asked, with `more` in it. */
const about =
  (more: object = {}): ViesReply =>
  (res, asked) =>
    reply(200, { ...asked, valid: true, name: 'ACME GMBH', ...more })(res, asked);
/** Holds every answer until `release`, then gives `last`. */
function hold(last: ViesReply) {
  const held: (() => void)[] = [];
  let open = false;
  vies.reply = (res, asked) => {
    if (open) last(res, asked);
    else held.push(() => last(res, asked));
  };
  return {
    release: () => {
      open = true;
      for (const go of held.splice(0)) go();
    },
  };
}

// ---------- workspaces ----------

const FEATURES = { 'finance.tax': true, 'money.entities': true, 'money.packs': true };
const seedActor = { userId: null, staffId: null, requestId: 'test.finance.hardening' };
const app = testApp();
let ws: Workspace;
/** Another tenant. */
let other: Workspace;
/** Workspaces whose caps the cases use up. */
let shared: Workspace;
let spent: Workspace;

/** Limits of the tenant laid over its plan's; an app made afterwards reads them. */
const limitTo = (tenantId: string, checks: number) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
      [tenantId, JSON.stringify({ [VAT_CHECKS_LIMIT_KEY]: checks })],
    ),
  );

beforeAll(async () => {
  vies.server = createServer((req, res) => {
    res.on('error', () => {});
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const asked = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, string>;
      vies.asked.push(asked);
      vies.reply(res, asked);
    });
  });
  await new Promise<void>((done) => vies.server.listen(0, '127.0.0.1', done));
  vies.url = `http://127.0.0.1:${(vies.server.address() as AddressInfo).port}/secret-path`;
  [ws, other, shared, spent] = await Promise.all([
    crmWorkspace(),
    crmWorkspace(),
    crmWorkspace(),
    crmWorkspace(),
  ]);
  for (const { tenantId } of [ws, other, shared, spent]) await overrideFeatures(tenantId, FEATURES);
  await limitTo(shared.tenantId, 4);
  await limitTo(spent.tenantId, 2);
}, 180_000);
afterAll(async () => {
  vies.server.closeAllConnections();
  await new Promise((done) => vies.server.close(done));
  await purgeTenants();
});
beforeEach(() => {
  vi.stubEnv('VIES_SOURCE', 'vies');
  vi.stubEnv('VIES_URL', vies.url);
  vies.asked.length = 0;
  vies.reply = about();
});
afterEach(() => {
  putBack();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

interface Body {
  code?: string;
  data?: { issues?: { path: string; code: string }[]; reason?: string };
}
const call = <T = Body>(
  path: string,
  input: unknown,
  {
    of = ws,
    as = of.members.admin,
    on = app,
  }: { of?: Workspace; as?: Member; on?: typeof app } = {},
) => answer<T>(on.as(as.session, of.host).call(path, input));
/** The answer of a call that must be a 200. */
async function ok<T>(path: string, input: unknown, of: Workspace = ws, on = app): Promise<T> {
  const res = await call<T>(path, input, { of, on });
  expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}
/** A refusal in short: `409 stale_version`, `422 vatNumber too_many`, `404 NOT_FOUND`. */
function told({ status, data }: { status: number; data: Body }): string {
  const issues = data?.data?.issues?.map((i) => `${i.path} ${i.code}`).join(', ');
  return status === 200 ? '200' : `${status} ${data?.data?.reason ?? issues ?? data?.code}`;
}

const contextOf = (of: Workspace) => ({
  db: of.db,
  actor: seedActor,
  tenant: { id: of.tenantId, name: 'Hardening Co' },
  limits: { 'money.entities': 500 },
});
/** A new entity with the pack of the registry in use applied; Swedish unless `over` says. */
async function entity(of: Workspace = ws, over: Partial<EntityInput> = {}): Promise<string> {
  const code = `H${newId().replaceAll('-', '').slice(-7).toUpperCase()}`;
  const input = { code, name: `Entity ${code}`, baseCurrency: 'EUR', country: 'SE', ...over };
  const { id } = await createEntity(contextOf(of), input);
  await applyPack(contextOf(of), { legalEntityId: id });
  return id;
}
const german = (legalEntityId: string, over: object = {}) => ({
  legalEntityId,
  country: 'DE',
  scheme: 'vat' as const,
  vatNumber: VALID,
  validFrom: '2026-01-01',
  ...over,
});
const settingsAt = (of: Workspace, legalEntityId: string) =>
  ok<{ version: number; dropped: string[] }>('finance.tax.settings.get', { legalEntityId }, of);

const sql = <T = Record<string, unknown>>(
  of: Workspace,
  text: string,
  params: unknown[] = [],
  role: 'admin' | 'migrator' = 'admin',
) => inTenant(role, 'tenant', of.tenantId, (c) => c.query(text, params), true) as Promise<T[]>;

/** How often each action and each topic is in the logs of the tenant. */
async function logged(of: Workspace): Promise<Record<string, number>> {
  const rows = await sql<{ name: string; n: number }>(
    of,
    `select 'audit ' || action as name, count(*)::int as n
       from (select action from tenant.audit_log union all
             select action from tenant.audit_log_v2) a group by action
     union all
     select 'event ' || topic, count(*)::int
       from (select topic from tenant.outbox union all
             select topic from tenant.outbox_v2) o group by topic`,
  );
  return Object.fromEntries(rows.map((row) => [row.name, row.n]));
}
/** What `after` counts more than `before`; nothing is ever counted less. */
const added = (before: Record<string, number>, after: Record<string, number>) =>
  Object.fromEntries(
    Object.entries(after)
      .map(([name, n]) => [name, n - (before[name] ?? 0)] as const)
      .filter(([, n]) => n !== 0),
  );
/** Everything a call of the nine may write in the tenant. */
const holdings = (of: Workspace) =>
  sql(
    of,
    `select (select json_agg(s order by legal_entity_id) from tenant.tax_entity_settings s) as settings,
            (select json_agg(r order by id) from tenant.tax_registrations r) as registrations,
            (select json_agg(v order by id) from tenant.tax_vat_checks v) as checks,
            (select count(*) from tenant.audit_log)::int as audit,
            (select count(*) from tenant.audit_log_v2)::int as audit_v2,
            (select count(*) from tenant.outbox)::int as outbox,
            (select count(*) from tenant.outbox_v2)::int as outbox_v2,
            (select count(*) from tenant.change_log)::int as feed`,
  );
const checksIn = (of: Workspace, number: string) =>
  sql<{ name: string; address: string }>(
    of,
    'select name, address from tenant.tax_vat_checks where number = $1',
    [number],
  );

// ---------- the module, loaded with a bad environment ----------

describe('the source', () => {
  const root = join(import.meta.dirname, '../../../..');
  // The parser of the repository's own checks (tools/checks/literal-text.mjs).
  const { parseSync } = createRequire(join(root, 'package.json'))('@swc/core') as {
    parseSync(text: string, options: object): unknown;
  };
  interface SyntaxNode {
    type: string;
    kind?: string;
    flags?: string;
    isStatic?: boolean;
    value?: unknown;
    callee?: SyntaxNode;
    property?: SyntaxNode;
    init?: SyntaxNode;
    expression?: SyntaxNode;
    argument?: SyntaxNode;
  }
  const FUNCTIONS =
    /^(Function(Declaration|Expression)|ArrowFunctionExpression|Constructor|(Class|Private)Method|(Method|Getter|Setter)Property)$/;
  /** A `Ts...` node is a type, but these hold an expression. */
  const TYPED = /^Ts(As|Satisfies|NonNull|ConstAssertion|TypeAssertion|Instantiation)/;
  /** Visits what runs when the module is loaded: everything but the bodies of functions. */
  function atLoad(text: string, visit: (node: SyntaxNode) => void): void {
    const walk = (value: unknown): void => {
      if (typeof value !== 'object' || value === null) return;
      const node = value as SyntaxNode;
      if (typeof node.type === 'string') {
        if (FUNCTIONS.test(node.type)) return;
        if (node.type.startsWith('Ts') && !TYPED.test(node.type)) return;
        if (/^(Class|Private)Property$/.test(node.type) && !node.isStatic) return;
        visit(node);
      }
      for (const child of Object.values(value)) walk(child);
    };
    walk(parseSync(text, { syntax: 'typescript', tsx: true }));
  }
  /** `value` without the types, parentheses and `await` around it. */
  function bare(value: SyntaxNode | undefined): SyntaxNode | undefined {
    if (value?.type === 'AwaitExpression') return bare(value.argument);
    const wrapped = value && (TYPED.test(value.type) || value.type === 'ParenthesisExpression');
    return wrapped ? bare(value.expression) : value;
  }
  /**
   * What a module could keep between two calls: a variable, an object or a list of its own, or
   * whatever a function made for it when it was loaded (a memory, a cache).
   */
  function moduleState(text: string): string[] {
    const found: string[] = [];
    atLoad(text, ({ type, kind, flags, init }) => {
      if (type === 'VariableDeclarator' && bare(init)?.type === 'CallExpression') {
        found.push('what a call made');
      }
      if (type === 'VariableDeclaration' && kind !== 'const') found.push('a variable');
      if (type === 'NewExpression' || type === 'ObjectExpression') found.push('an object');
      if (type === 'ArrayExpression') found.push('a list');
      if (type === 'ClassProperty' || type === 'PrivateProperty') found.push('a static member');
      if (type === 'RegExpLiteral' && /[gy]/.test(flags ?? '')) {
        found.push('an expression that remembers its place');
      }
    });
    // Also inside a function: nothing is kept on the process.
    if (/\b(?:globalThis|global)\b/.test(text)) found.push('a global');
    return found;
  }
  /** How many calls of `name` run when the module is loaded. */
  function callsAtLoad(text: string, name: string): number {
    let calls = 0;
    atLoad(text, ({ type, callee }) => {
      if (type !== 'CallExpression') return;
      const called = callee?.type === 'MemberExpression' ? callee.property : callee;
      if (called?.value === name) calls += 1;
    });
    return calls;
  }
  /** The source files below `dir` of the repository. */
  const sources = (dir: string) =>
    readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file) && !/(^|\/)(node_modules|dist)\//.test(file))
      .map((file) => join(root, dir, file))
      .map((file) => ({ file: relative(root, file), text: readFileSync(file, 'utf8') }));

  it('no module of src/finance keeps anything between two calls', () => {
    const bad: [string, string][] = [
      ['let last = null;', 'a variable'],
      ['var last;', 'a variable'],
      ['const seen = new Map<string, string>();', 'an object'],
      ['const seen = Object.freeze({ a: {} });', 'an object'],
      ['export const seen: string[] = [];', 'a list'],
      ['const FORM = /a/g;', 'an expression that remembers its place'],
      ['class Cache { static last = 1; }', 'a static member'],
      ['const seen = memory();', 'what a call made'],
      ['const seen = (await makeCache(60)) as Cache;', 'what a call made'],
      ['const keep = (() => { const m = new Map(); return m; })();', 'what a call made'],
      ['function f() { (globalThis as any).x = 1; }', 'a global'],
    ];
    for (const [text, what] of bad) {
      expect(moduleState(text), text).toContain(what);
    }
    const good = `const A = 'x'; const B = \`\${A}\`; const F = /a/i; const f = () => new Map();
      interface X { a: string[] } export function g() { let n = 0; return [n, { n }]; }`;
    expect(moduleState(good)).toEqual([]);

    const files = sources('packages/server/src/finance');
    expect(files.map(({ file }) => file.split('/').at(-1)).sort()).toEqual(
      expect.arrayContaining(['registrations.ts', 'tax-settings.ts', 'tax.ts', 'vat.ts']),
    );
    for (const { file, text } of files) expect(moduleState(text), file).toEqual([]);
  });

  it('VIES_SOURCE is read on a call: no module asks for the adapter when it is loaded', () => {
    // This file set it before anything was imported, and the whole server is here all the same.
    expect(sourceAtImport).toBe('nonsense');
    expect(Object.keys(server)).toContain('packRegistry');
    expect(() => viesAdapter({ VIES_SOURCE: 'nonsense' })).toThrow(/VIES_SOURCE/);

    expect(callsAtLoad('const a = viesAdapter(process.env);', 'viesAdapter')).toBe(1);
    expect(callsAtLoad('run({ vies: adapters.viesAdapter() });', 'viesAdapter')).toBe(1);
    expect(callsAtLoad('const a = () => viesAdapter();', 'viesAdapter')).toBe(0);
    const naming = ['packages', 'apps']
      .flatMap((dir) => readdirSync(join(root, dir)).map((name) => `${dir}/${name}`))
      .flatMap((dir) => ['src', 'server'].map((part) => `${dir}/${part}`))
      .filter((dir) => readdirSync(join(root, dir, '..')).includes(dir.split('/').at(-1) ?? ''))
      .flatMap(sources)
      .filter(({ text }) => text.includes('viesAdapter'));
    expect(naming.map(({ file }) => file)).toContain('packages/server/src/finance/vat.ts');
    for (const { file, text } of naming) expect(callsAtLoad(text, 'viesAdapter'), file).toBe(0);
  });
});

// ---------- many changes at once ----------

describe('the changes of two companies at once', () => {
  it.each([0, 1, 2, 3])(
    'sets, creates and applies beside update and setArchived: each real change once in the logs (order %i)',
    async (turn) => {
      useXaWith(V0);
      const ids = [
        await entity(ws, { country: 'XA' }),
        await entity(ws, { country: 'XA' }),
      ] as const;
      // The next version of the pack has one more code, so an apply has something to do.
      useXaWith(V1, [xaCode('N1')]);
      const before = await logged(ws);
      const calls = ids.flatMap((id, company): [string, string, object][] => [
        ...[['S20'], ['R10'], ['K'], ['S20', 'K']].map((offeredCodes): [string, string, object] => [
          `set ${company}`,
          'finance.tax.settings.set',
          { legalEntityId: id, expectedVersion: 1, offeredCodes },
        ]),
        ...['DE', 'DE', 'SE', 'SE'].map((country): [string, string, object] => [
          `create ${company} ${country}`,
          'finance.tax.registrations.create',
          german(id, { country, vatNumber: country === 'DE' ? VALID : 'SE556677889901' }),
        ]),
        [`apply ${company}`, 'money.packs.apply', { legalEntityId: id }],
        [`apply ${company}`, 'money.packs.apply', { legalEntityId: id }],
        [
          `update ${company}`,
          'money.entities.update',
          { id, expectedVersion: 1, patch: { legalName: 'New AB' } },
        ],
      ]);
      // The second company is archived meanwhile.
      const archive = { id: ids[1], archived: true };
      calls.push(['archive 1', 'money.entities.setArchived', archive]);
      const from = turn * 6;
      const turned = [...calls.slice(from), ...calls.slice(0, from)];
      expect(turned).toHaveLength(23);
      const answers = await Promise.all(
        turned.map(async ([name, path, input]) => ({ name, told: told(await call(path, input)) })),
      );
      const all = JSON.stringify(answers);
      const won = (name: string) =>
        answers.filter((a) => a.name.startsWith(name) && a.told === '200').length;

      const ARCHIVED = '422 legalEntityId archived';
      const lost: Record<string, string[]> = {
        set: ['409 stale_version'],
        create: ['409 registration_exists'],
        apply: [],
        update: ['409 version'],
        archive: [],
      };
      for (const { name, told: said } of answers) {
        const [kind = '', company] = name.split(' ');
        const allowed = ['200', ...(lost[kind] ?? [])];
        if (company === '1' && ['set', 'create'].includes(kind)) allowed.push(ARCHIVED);
        expect(allowed, `${name}: ${all}`).toContain(said);
      }
      // The first company stays open: exactly one of each choice wins there.
      expect([won('set 0'), won('create 0 DE'), won('create 0 SE')], all).toEqual([1, 1, 1]);
      expect([won('apply'), won('archive')], all).toEqual([4, 1]);
      expect(won('set 1'), all).toBeLessThanOrEqual(1);

      // A set that came before the apply made a limited list, which the new code then joined.
      const stored = await sql<{ id: string; offered: string[]; version: number }>(
        ws,
        `select legal_entity_id::text as id, offered_codes as offered, version
           from tenant.tax_entity_settings where legal_entity_id = any($1::uuid[])`,
        [ids],
      );
      const joined = stored.filter((row) => row.offered?.includes('N1')).length;
      expect(stored.reduce((sum, row) => sum + row.version, 0)).toBe(2 + won('set') + joined);
      expect(added(before, await logged(ws)), all).toEqual({
        'audit finance.tax.settings.set': won('set'),
        'audit finance.tax.registration.create': won('create'),
        'audit money.pack.applied': 2,
        ...(won('update') > 0 ? { 'audit money.entity.update': won('update') } : {}),
        'audit money.entity.archive': 1,
        'event finance.tax.changed': won('set') + won('create') + joined,
        'event money.pack.applied': 2,
        'event money.entity.updated': won('update') + 1,
      });
      for (const id of ids) {
        const rows = await listRegistrations(ws.db, id);
        const company = ids.indexOf(id);
        expect(rows).toHaveLength(won(`create ${company}`));
      }
    },
  );

  it('three times as many calls as the pool has connections: all end, and another tenant is answered', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const [id, theirs] = [await entity(), await entity(other)];
    const { id: row } = await createRegistration(contextOf(ws), german(id));
    const { id: gone } = await createRegistration(
      contextOf(ws),
      german(id, { country: 'FI', vatNumber: 'FI12345678' }),
    );
    const calls: [string, object][] = Array.from({ length: 5 }, (_, i): [string, object][] => [
      [
        'finance.tax.settings.set',
        { legalEntityId: id, expectedVersion: 1, offeredCodes: ['S25'] },
      ],
      [
        'finance.tax.registrations.create',
        german(id, { country: 'FR', vatNumber: 'FR12345678902' }),
      ],
      [
        'finance.tax.registrations.update',
        { id: row, expectedVersion: 1, patch: { validTo: '2030-12-31' } },
      ],
      ['finance.tax.registrations.remove', { id: gone }],
      ['finance.vat.check', { vatNumber: `DE98765430${i}`, legalEntityId: id }],
      ['money.packs.apply', { legalEntityId: id }],
    ]).flat();
    expect(calls).toHaveLength(30);
    const running = Promise.all(
      calls.map(async ([path, input]) => `${path} ${told(await call(path, input))}`),
    );
    const read = settingsAt(other, theirs);
    const ended = await running;
    expect(await read).toMatchObject({ version: 1 });
    const count = (text: string) => ended.filter((line) => line === text).length;
    const once = (path: string, refusal: string) =>
      expect([count(`${path} 200`), count(`${path} ${refusal}`)], ended.join('\n')).toEqual([1, 4]);
    once('finance.tax.settings.set', '409 stale_version');
    once('finance.tax.registrations.create', '409 registration_exists');
    once('finance.tax.registrations.update', '409 stale_version');
    once('finance.tax.registrations.remove', '404 NOT_FOUND');
    expect(count('finance.vat.check 200')).toBe(5);
    expect(count('money.packs.apply 200')).toBe(5);
    // No transaction waited until its limit.
    expect(warned.mock.calls.flat().filter((line) => String(line).startsWith('tx.'))).toEqual([]);
  });
});

// ---------- a hostile VIES ----------

describe('a VIES that hangs or lies', () => {
  const TROUBLE = /https?:|127\.0\.0\.1|secret-path|\n\s*at |Error|<html/;
  const numberOf = (i: number) => `1111111${String(i).padStart(2, '0')}`;
  /** The nine members of a check without evidence, and no text of what went wrong. */
  function nothingKnown(res: { status: number; data: unknown }, number: string): void {
    expect(res).toEqual({
      status: 200,
      data: {
        status: 'unavailable',
        country: 'DE',
        number,
        name: '',
        address: '',
        requestIdentifier: '',
        checkedAt: expect.any(String),
        source: 'vies',
      },
    });
    expect(JSON.stringify(res.data)).not.toMatch(TROUBLE);
  }

  it('while more checks hang than the pool has connections, every other call goes on', async () => {
    const [id, theirs] = [await entity(), await entity(other)];
    const before = await logged(ws);
    const page = hold(reply(200, `<html>${vies.url}</html>`, { 'content-type': 'text/html' }));
    const numbers = Array.from({ length: 12 }, (_, i) => numberOf(i));
    const checks = numbers.map((number) => call('finance.vat.check', { vatNumber: `DE${number}` }));
    try {
      await vi.waitFor(() => expect(vies.asked).toHaveLength(12), { timeout: 4000, interval: 10 });
      expect(await settingsAt(other, theirs)).toMatchObject({ version: 1 });
      const set = { legalEntityId: id, expectedVersion: 1, offeredCodes: ['S25'] };
      await ok('finance.tax.settings.set', set);
      await ok('finance.tax.registrations.create', german(id));
      await ok('finance.vat.history', { vatNumber: VALID });
    } finally {
      page.release();
    }
    for (const [i, res] of (await Promise.all(checks)).entries()) {
      nothingKnown(res, numbers[i] ?? '');
    }
    for (const number of numbers) expect(await checksIn(ws, number)).toEqual([]);
    expect(added(before, await logged(ws))).toMatchObject({
      'audit finance.vat.asked': 12,
      'event finance.vat.asked': 12,
    });
    expect(added(before, await logged(ws))).not.toHaveProperty('audit finance.vat.checked');
  });

  it('a VIES that never answers ends the call at the time bound, counted and not stored', async () => {
    const f = await fresh();
    hold(about());
    const adapter = viesAdapter({ VIES_SOURCE: 'vies', VIES_URL: vies.url }, { timeoutMs: 200 });
    const check = await checkVatNumber(f.ctx, { vatNumber: VALID }, { adapter });
    expect(check).toMatchObject({ status: 'unavailable', name: '', source: 'vies' });
    expect(vies.asked).toHaveLength(1);
    expect(await storedVatCheck(f.db, { vatNumber: VALID, maxAgeDays: 3650 })).toBeNull();
  });

  const MEGABYTE = 1024 * 1024;
  it.each<[string, string, ViesReply]>([
    ['a page of a megabyte', '211111101', reply(200, `<html>${'x'.repeat(MEGABYTE - 20)}</html>`)],
    ['a page over a megabyte', '211111102', reply(200, `<html>${'x'.repeat(MEGABYTE)}</html>`)],
    [
      'a clear answer over a megabyte',
      '211111103',
      about({ name: 'x'.repeat(MEGABYTE), address: 'http://evil.test' }),
    ],
    ['an answer about another country', '211111104', about({ countryCode: 'FR' })],
    [
      'a country that is no text',
      '211111105',
      about({ countryCode: { toString: 'DE' }, name: 'http://evil.test' }),
    ],
    [
      'an error page with a stack',
      '211111106',
      reply(500, `<html>Error: boom\n    at check (http://evil.test/a.js:1:1)</html>`),
    ],
    [
      'an error with text of its own',
      '211111107',
      reply(400, {
        actionSucceed: false,
        errorWrappers: [{ error: 'Error: boom\n    at x', message: 'http://evil.test' }],
      }),
    ],
    ['a redirect', '211111108', reply(302, '', { location: 'http://evil.test/' })],
    ['a cut connection', '211111109', (res) => void res.socket?.destroy()],
    ['`valid` as text', '211111110', about({ valid: 'true' })],
    [
      '`valid` only on the prototype member',
      '211111111',
      reply(200, '{"__proto__":{"valid":true},"countryCode":"DE"}'),
    ],
  ])('%s is `unavailable` and leaves no evidence', async (_what, number, answered) => {
    vies.reply = answered;
    nothingKnown(await call('finance.vat.check', { vatNumber: `DE${number}` }), number);
    expect(vies.asked).toHaveLength(1);
    expect(await checksIn(ws, number)).toEqual([]);
  });

  it('a clear answer with a hostile name is evidence with the name as bounded plain text', async () => {
    const name = `\u0000\uD800');--<script>${'\u{1F600}'.repeat(100_000)}`;
    vies.reply = about({ name, address: { toString: 'x' }, requestIdentifier: ['WAPI'] });
    const input = { vatNumber: 'DE311111101' };
    const check = await ok<{ name: string }>('finance.vat.check', input);
    expect(check).toMatchObject({ status: 'valid', address: '', requestIdentifier: '' });
    expect(check.name).toBe(`');--<script>${'\u{1F600}'.repeat(500 - 13)}`);
    expect(await checksIn(ws, '311111101')).toEqual([{ name: check.name, address: '' }]);
    expect(await ok('finance.vat.history', input)).toEqual({ checks: [check] });
  });
});

// ---------- the cap ----------

describe('the cap of a day', () => {
  const askedIn = async (of: Workspace) => (await logged(of))['event finance.vat.asked'] ?? 0;

  it('is not passed by many spellings, members and requesters of one number at once', async () => {
    const own = { baseCurrency: 'SEK' };
    const requesters = [
      {},
      { legalEntityId: await entity(shared, { ...own, vatNumber: 'SE556677889901' }) },
      { legalEntityId: await entity(shared, { ...own, vatNumber: 'SE556016068001' }) },
    ];
    // No answer is stored, so no call can be spared by evidence: only the cap holds them.
    vies.reply = reply(500, {});
    const spellings = [
      'DE400000001',
      'de400000001',
      'DE 400 000 001',
      'D-E.4-0-0.000 001',
      '\u00A0DE400000001\u2003',
      '\tde4 0 0 0 0 0 0 0 1\n',
    ];
    const calls = Array.from({ length: 24 }, (_, i) =>
      call(
        'finance.vat.check',
        { vatNumber: spellings[i % 6], ...requesters[i % 3] },
        { of: shared, as: shared.members[ROLE_NAMES[Math.floor(i / 6)] ?? 'admin'] },
      ),
    );
    const answers = (await Promise.all(calls)).map(told);
    expect(
      answers.filter((a) => a === '200'),
      answers.join('\n'),
    ).toHaveLength(4);
    expect(answers.filter((a) => a === '422 vatNumber too_many')).toHaveLength(20);
    expect(await askedIn(shared)).toBe(4);
    // Every spelling was the one number.
    expect(vies.asked).toHaveLength(4);
    for (const asked of vies.asked) {
      expect(asked).toMatchObject({ countryCode: 'DE', vatNumber: '400000001' });
    }
  });

  it('one member uses it up: new checks stop until the day ends, nothing else does, and staff can raise it', async () => {
    const vat = (number: string, as: Member, on = app) =>
      call('finance.vat.check', { vatNumber: number }, { of: spent, as, on });
    const { admin, viewer } = spent.members;
    const legalEntityId = await entity(spent);
    expect(told(await vat(VALID, viewer))).toBe('200');
    expect(told(await vat('DE500000002', viewer))).toBe('200');
    const tooMany = '422 vatNumber too_many';
    for (const member of [viewer, admin]) {
      expect(told(await vat('DE500000003', member))).toBe(tooMany);
    }
    expect(await askedIn(spent)).toBe(2);

    // What the tenant knows is still answered, and every other procedure works.
    expect(told(await vat(VALID, admin))).toBe('200');
    const stored = await storedVatCheck(spent.db, { vatNumber: VALID, maxAgeDays: 30 });
    expect(stored).toMatchObject({ status: 'valid', number: '123456788' });
    const at = <T = unknown>(path: string, input: object) => ok<T>(path, input, spent);
    expect(await at('finance.vat.history', { vatNumber: VALID })).toEqual({ checks: [stored] });
    await at('finance.tax.codes.list', { legalEntityId });
    await at('finance.tax.settings.get', { legalEntityId });
    await at('finance.tax.settings.set', { legalEntityId, expectedVersion: 1, offeredCodes: [] });
    const row = await at<{ id: string }>('finance.tax.registrations.create', german(legalEntityId));
    const patch = { validTo: '2030-12-31' };
    await at('finance.tax.registrations.update', { id: row.id, expectedVersion: 1, patch });
    await at('finance.tax.registrations.list', { legalEntityId });
    await at('finance.tax.registrations.remove', { id: row.id });
    expect(vies.asked).toHaveLength(2);

    // The calls were made on the day before: a new day has its own.
    for (const table of ['outbox', 'outbox_v2']) {
      await sql(
        spent,
        `update tenant.${table}
            set created_at = date_trunc('day', now(), 'UTC') - interval '1 millisecond'
          where topic = 'finance.vat.asked'`,
        [],
        'migrator',
      );
    }
    expect(told(await vat('DE500000003', viewer))).toBe('200');
    expect(told(await vat('DE500000004', viewer))).toBe('200');
    expect(told(await vat('DE500000005', viewer))).toBe(tooMany);
    // Staff raise the limit; an app that reads it anew answers.
    await limitTo(spent.tenantId, 3);
    const raised = testApp();
    expect(told(await vat('DE500000005', viewer, raised))).toBe('200');
    expect(told(await vat('DE500000006', viewer, raised))).toBe(tooMany);
  });

  it('its count reads none of ten thousand older events of the tenant', async () => {
    const f = await fresh();
    const texts: { text: string; params: readonly unknown[] }[] = [];
    interface Node {
      'Node Type': string;
      'Relation Name'?: string;
      'Actual Rows': number;
      'Actual Loops': number;
      'Rows Removed by Filter'?: number;
      'Rows Removed by Index Recheck'?: number;
      Plans?: Node[];
    }
    /** The rows of the outbox tables a statement took up, kept or not. */
    const rowsRead = (node: Node): number =>
      (node['Relation Name']?.startsWith('outbox')
        ? node['Actual Loops'] *
          (node['Actual Rows'] +
            (node['Rows Removed by Filter'] ?? 0) +
            (node['Rows Removed by Index Recheck'] ?? 0))
        : 0) + (node.Plans ?? []).reduce((sum, child) => sum + rowsRead(child), 0);

    // One transaction as the API's own role, rolled back: the events reach no other test.
    await inTenant('client', f.t.target, f.t.tenantId, async (c) => {
      const old = Date.now() - 13 * 86_400_000;
      const idAt = (ms: number) => {
        const hex = ms.toString(16).padStart(12, '0');
        return `${hex.slice(0, 8)}-${hex.slice(8)}${newId().slice(13)}`;
      };
      const events = (table: string, topic: string, ids: string[], ms: number) =>
        c.query(
          `insert into tenant.${table} (tenant_id, id, topic, payload, created_at, processed_at)
           select $1::uuid, x::uuid, $2, '{}'::jsonb, $4::timestamptz, now()
             from jsonb_array_elements_text($3::jsonb) x`,
          [f.t.tenantId, topic, JSON.stringify(ids), new Date(ms).toISOString()],
        );
      for (const table of ['outbox', 'outbox_v2']) {
        const ids = Array.from({ length: 5000 }, (_, i) => idAt(old + i));
        await events(table, 'records.changed', ids, old);
        await events(table, 'finance.vat.asked', [newId()], Date.now());
      }
      const tx = {
        tenantId: f.t.tenantId,
        query: (text: string, params: readonly unknown[] = []) => {
          texts.push({ text, params });
          return c.query(text, params);
        },
      } as unknown as Parameters<typeof holdToCap>[0];
      await holdToCap(tx, 3);
      const count = texts.find(({ text }) => text.includes('count(*)'));
      if (!count) throw new Error('the cap counts nothing');
      const read = async (text: string) => {
        const [row] = await c.query<{ 'QUERY PLAN': { Plan: Node }[] }>(
          `explain (analyze, buffers, format json) ${text}`,
          count.params,
        );
        return rowsRead(row?.['QUERY PLAN'][0]?.Plan as Node);
      };
      // What is proved is that the index can use the bound. Which plan a table gets that other files
      // just emptied (few live rows, old index pages) is chance, so a scan is priced out here.
      await c.query(`select set_config('enable_seqscan', 'off', true)`);
      // The planner may walk a part of today that is still a few pages small, other tenants' rows
      // with it; the old events are ten thousand, so they are in this number or they are not.
      expect(await read(count.text)).toBeLessThan(1000);
      // The control: without the bound on the id the same statement takes up all of them.
      const unbound = count.text.replace(/and o\.id >= [\s\S]*$/, '');
      expect(unbound).not.toBe(count.text);
      expect(await read(unbound)).toBeGreaterThanOrEqual(10_000);
      await expect(holdToCap(tx, 2)).rejects.toMatchObject({ issues: [{ code: 'too_many' }] });
    });
  });

  /** `holdToCap` on an open connection of the API's own role. */
  const holdOn = (tenantId: string, query: unknown, cap: number) =>
    holdToCap({ tenantId, query } as unknown as Parameters<typeof holdToCap>[0], cap);

  it('its day is the UTC day, whatever the time zone of the session', async () => {
    const f = await fresh();
    await inTenant('client', f.t.target, f.t.tenantId, async (c) => {
      // Zones on both sides of UTC: at any hour the local day of one of them is not the UTC day.
      const [day] = await c.query<{ start: string }>(
        `select (extract(epoch from date_trunc('day', now(), 'UTC')) * 1000)::text as start`,
      );
      const start = Number(day?.start);
      for (const ms of [start - 1, start]) {
        await c.query(
          `insert into tenant.outbox_v2 (tenant_id, id, topic, payload, created_at, processed_at)
           values ($1::uuid, $2::uuid, 'finance.vat.asked', '{}'::jsonb, $3::timestamptz, now())`,
          [f.t.tenantId, newId(), new Date(ms).toISOString()],
        );
      }
      const query = c.query.bind(c);
      for (const zone of ['Pacific/Kiritimati', 'Etc/GMT+12', 'Etc/UTC']) {
        await c.query(`select set_config('timezone', $1, true)`, [zone]);
        await holdOn(f.t.tenantId, query, 2);
        await expect(holdOn(f.t.tenantId, query, 1)).rejects.toMatchObject({
          issues: [{ code: 'too_many' }],
        });
      }
    });
  });

  it("its lock is the tenant's own: another tenant does not wait for it", async () => {
    const [a, b] = [await fresh(), await fresh()];
    await inTenant('client', a.t.target, a.t.tenantId, async (held) => {
      await holdOn(a.t.tenantId, held.query.bind(held), 1);
      const attempt = (f: typeof a) =>
        inTenant('client', f.t.target, f.t.tenantId, async (c) => {
          await c.query(`select set_config('lock_timeout', '1s', true)`);
          await holdOn(f.t.tenantId, c.query.bind(c), 1);
        });
      await attempt(b);
      await expect(attempt(a)).rejects.toMatchObject({ code: '55P03' });
    });
  });
});

// ---------- careless input ----------

describe('careless input', () => {
  const LONG = 'x'.repeat(10_000);
  const HALF = '\uD800';
  const NO_DAY = '2026-02-30';
  /** Refused for every member: wrong types, and text that is nothing any member takes. */
  const JUNK: unknown[] = [
    5,
    true,
    {},
    [[]],
    JSON.parse('{"__proto__":{"polluted":true}}'),
    LONG,
    HALF,
    'a\u0000b',
    '__proto__',
    'constructor',
    NO_DAY,
    '',
  ];
  /** The members of each procedure; `null` is refused too, unless it says something there. */
  const NULLABLE = ['offeredCodes', 'defaultSalesCode', 'defaultPurchaseCode', 'validTo', 'region'];
  const LISTS = ['offeredCodes', 'exemptionOptions'];

  interface Ids {
    entityId: string;
    id: string;
  }
  const inputs: Record<string, (ids: Ids) => Record<string, unknown>> = {
    'finance.tax.codes.list': ({ entityId }) => ({ legalEntityId: entityId, day: '2026-07-01' }),
    'finance.tax.settings.get': ({ entityId }) => ({ legalEntityId: entityId }),
    'finance.tax.settings.set': ({ entityId }) => ({
      legalEntityId: entityId,
      expectedVersion: 1,
      offeredCodes: ['S25'],
      defaultSalesCode: 'S12',
      defaultPurchaseCode: 'S6',
      exemptionOptions: [],
    }),
    'finance.tax.registrations.list': ({ entityId }) => ({ legalEntityId: entityId }),
    'finance.tax.registrations.create': ({ entityId }) => ({
      ...german(entityId, { country: 'FR', vatNumber: 'FR12345678902' }),
      region: null,
      validTo: '2030-12-31',
    }),
    'finance.tax.registrations.update': ({ id }) => ({
      id,
      expectedVersion: 1,
      patch: { vatNumber: 'DE123456780', validFrom: '2026-02-01', validTo: '2030-12-31' },
    }),
    'finance.tax.registrations.remove': ({ id }) => ({ id }),
    'finance.vat.check': ({ entityId }) => ({ vatNumber: 'DE600000002', legalEntityId: entityId }),
    'finance.vat.history': () => ({ vatNumber: VALID }),
  };

  /** `input` with one member replaced, wherever it is, by each junk value. */
  function spoiled(input: Record<string, unknown>): [string, unknown][] {
    const out: [string, unknown][] = [];
    for (const [name, value] of Object.entries(input)) {
      const put = (next: unknown) => out.push([name, { ...input, [name]: next }]);
      if (name === 'patch') {
        for (const [at, patch] of spoiled(value as Record<string, unknown>)) {
          out.push([`patch.${at}`, { ...input, patch }]);
        }
        // An empty patch is a change of nothing, so `{}` is not among its junk.
        for (const next of [5, true, [], [[]], null, LONG, '']) put(next);
        continue;
      }
      for (const next of JUNK) put(next);
      if (!NULLABLE.includes(name)) put(null);
      if (LISTS.includes(name)) {
        for (const entry of [...JUNK, null]) put([entry]);
        put(Array.from({ length: 201 }, () => 'S25'));
      } else put([]);
    }
    return out;
  }

  it.each(Object.keys(inputs))(
    '%s: every member spoiled in turn is a 4xx and writes nothing',
    async (path) => {
      const entityId = await entity();
      const { id } = await createRegistration(contextOf(ws), german(entityId));
      const input = inputs[path]?.({ entityId, id }) ?? {};
      const before = await holdings(ws);
      const own = JSON.stringify(input).slice(1);
      const cases: [string, unknown][] = [
        ...spoiled(input),
        ...[null, 5, 'x', LONG, true, [], [input]].map((whole): [string, unknown] => ['', whole]),
        ['', {}],
        ['a member of no name', { ...input, polluted: 1 }],
        ['__proto__ beside', JSON.parse(`{"__proto__":{"polluted":true},${own}`)],
      ];
      for (const version of [-1, 0, 1.5, 1e21, 2 ** 53, '1']) {
        if ('expectedVersion' in input) {
          cases.push(['expectedVersion', { ...input, expectedVersion: version }]);
        }
      }
      const answers = await Promise.all(
        cases.map(async ([at, spoiledInput]) => {
          const res = await call(path, spoiledInput);
          const sent = JSON.stringify(spoiledInput)?.slice(0, 200);
          return { at, sent, status: res.status, said: JSON.stringify(res.data).slice(0, 200) };
        }),
      );
      expect(answers.filter(({ status }) => status < 400 || status >= 500)).toEqual([]);
      expect(await holdings(ws)).toEqual(before);
      expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
      expect(vies.asked).toEqual([]);
      // The control: the input as it was is taken.
      await ok(path, input);
    },
  );
});

// ---------- rows no procedure wrote ----------

describe('rows no procedure would write', () => {
  const plant = (text: string, params: unknown[]) => sql(ws, text, params, 'migrator');
  const settingsRow = `insert into tenant.tax_entity_settings
      (tenant_id, legal_entity_id, pack_id, offered_codes, default_sales_code,
       default_purchase_code, exemption_options, known_codes, version)
    values ($1::uuid, $2::uuid, $3, $4::text[], $5, $6, $7::text[], $8::text[], $9)
    on conflict (tenant_id, legal_entity_id) do update
      set pack_id = excluded.pack_id, offered_codes = excluded.offered_codes,
          default_sales_code = excluded.default_sales_code,
          default_purchase_code = excluded.default_purchase_code,
          exemption_options = excluded.exemption_options, known_codes = excluded.known_codes,
          version = excluded.version`;
  interface Codes {
    codes: { code: string; offered: boolean }[];
  }

  it('settings of another pack count as none, and a set replaces them', async () => {
    const id = await entity();
    await plant(settingsRow, [ws.tenantId, id, 'zz', ['Q1'], 'Q1', 'Q2', ['q'], ['Q1'], 7]);
    const settings = await settingsAt(ws, id);
    expect(settings).toMatchObject({
      packId: 'se',
      offeredCodes: null,
      defaultSalesCode: 'S25',
      exemptionOptions: [],
      dropped: [],
      version: 0,
    });
    const { codes } = await ok<Codes>('finance.tax.codes.list', { legalEntityId: id });
    expect(codes.length).toBeGreaterThan(0);
    expect(codes.every((code) => code.offered)).toBe(true);
    const set = { legalEntityId: id, expectedVersion: 0, offeredCodes: ['S12'] };
    expect(await ok('finance.tax.settings.set', set)).toMatchObject({
      offeredCodes: ['S12'],
      dropped: [],
      version: 8,
    });
  });

  it('codes the pack never had are named in `dropped`, whatever they hold, and nothing fails', async () => {
    const id = await entity();
    const odd = ['__proto__', 'x'.repeat(300), "'); --", 'S99'];
    const params = [ws.tenantId, id, 'se', ['S25', ...odd], 'NONE', 'constructor', ['q'], odd, 3];
    await plant(settingsRow, params);
    const settings = await settingsAt(ws, id);
    expect(settings).toMatchObject({
      offeredCodes: ['S25'],
      defaultSalesCode: 'S25',
      defaultPurchaseCode: 'S25',
      exemptionOptions: [],
      version: 3,
    });
    expect([...settings.dropped].sort()).toEqual([...odd, 'NONE', 'constructor', 'q'].sort());
    const { codes } = await ok<Codes>('finance.tax.codes.list', { legalEntityId: id });
    expect(codes.filter((code) => code.offered).map((code) => code.code)).toEqual(['S25']);
    const set = { legalEntityId: id, expectedVersion: 3, defaultSalesCode: 'S6' };
    expect(await ok('finance.tax.settings.set', set)).toMatchObject({ defaultSalesCode: 'S6' });
  });

  it('a registration of a scheme and a region the pack does not have is listed, ended and removed', async () => {
    const legalEntityId = await entity();
    const id = newId();
    await plant(
      `insert into tenant.tax_registrations
         (tenant_id, id, legal_entity_id, country, region, scheme, vat_number, valid_from, valid_to)
       values ($1::uuid, $2::uuid, $3::uuid, 'ZZ', 'QQ', 'us_sales_tax', $4, '0001-01-01', 'infinity')`,
      [ws.tenantId, id, legalEntityId, 'x'.repeat(500)],
    );
    const list = await ok('finance.tax.registrations.list', { legalEntityId });
    expect(list).toMatchObject({
      registrations: [{ id, country: 'ZZ', region: 'QQ', scheme: 'us_sales_tax' }],
    });
    const patch = { validTo: '2026-06-30' };
    const update = { id, expectedVersion: 1, patch };
    expect(await ok('finance.tax.registrations.update', update)).toMatchObject(patch);
    expect(await ok('finance.tax.registrations.remove', { id })).toEqual({ removed: true });
  });
});

// ---------- errors and logs ----------

describe('what an error and the logs tell', () => {
  const OWN = 'SE811228987401';
  const NEXT = 'SE790310123401';
  const BUYER = 'DE700000002';
  const SECRETS = [
    '8112289874',
    '7903101234',
    '700000002',
    'Berta',
    'Schulz',
    'Lindenweg',
    'WAPISECRET',
    'Persson',
  ];
  /** Catches every line this process logs. */
  function lines(): string[] {
    const written: string[] = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        written.push(args.map(String).join(' '));
      });
    }
    return written;
  }

  it('an error of the database is a 500 that says nothing, and its report holds no number', async () => {
    const legalEntityId = await entity();
    const { id } = await createRegistration(contextOf(ws), german(legalEntityId));
    // The last version an integer holds: the statement that counts it on fails in the database.
    const last = 2 ** 31 - 1;
    for (const [table, column, key] of [
      ['tax_entity_settings', 'legal_entity_id', legalEntityId],
      ['tax_registrations', 'id', id],
    ]) {
      const text = `update tenant.${table} set version = $1 where ${column} = $2::uuid`;
      await sql(ws, text, [last, key], 'migrator');
    }
    const [{ name }] = (await withConn('migrator', 'platform', (c) =>
      c.query<{ name: string }>('select name from platform.tenants where id = $1::uuid', [
        ws.tenantId,
      ]),
    )) as [{ name: string }];
    const written = lines();
    const reported: unknown[] = [];
    const on = testApp({ reportError: (error) => void reported.push(error) });
    const before = await holdings(ws);
    for (const [path, input] of [
      ['finance.tax.settings.set', { legalEntityId, expectedVersion: last, offeredCodes: [] }],
      [
        'finance.tax.registrations.update',
        { id, expectedVersion: last, patch: { vatNumber: BUYER, validTo: '2030-12-31' } },
      ],
    ] as const) {
      const res = await call(path, input, { on });
      const said = JSON.stringify(res.data);
      expect(res.status, said).toBe(500);
      expect(res.data.code).toBe('INTERNAL_SERVER_ERROR');
      for (const secret of ['tenant', 'tax_', 'integer', 'range', 'update', ws.tenantId, name]) {
        expect(said, secret).not.toContain(secret);
      }
      expect(said).not.toMatch(/\n\s*at /);
    }
    expect(await holdings(ws)).toEqual(before);
    // The control: both were errors of the database.
    expect(reported.map((error) => (error as { code?: string }).code)).toEqual(['22003', '22003']);
    const kept = [
      ...written,
      ...reported.map((error) => envelopeOf(error, 'req-1', 'https://k@sentry.test/1')),
    ].join('\n');
    for (const secret of ['700000002', '123456788']) expect(kept).not.toContain(secret);
  });

  it('no audit row, event, feed row or log line of the nine holds a number, a name or an address', async () => {
    const legalEntityId = await entity(ws, {
      name: 'Anna Persson',
      legalName: 'Anna Persson',
      vatNumber: OWN,
    });
    const rows = async () =>
      sql<{ id: string; row: string }>(
        ws,
        ['audit_log', 'audit_log_v2', 'outbox', 'outbox_v2', 'change_log']
          .map(
            (table) => `select '${table}' as id, to_jsonb(t)::text as row from tenant.${table} t`,
          )
          .join(' union all '),
      );
    // The entity's own audit row, of `money.entities.*`, holds what was typed (part 14).
    const old = new Set((await rows()).map(({ row }) => row));
    const written = lines();
    vies.reply = about({
      name: 'Berta Schulz',
      address: 'Lindenweg 7',
      requestIdentifier: 'WAPISECRET1',
    });
    const refused = async (path: string, input: object, status: number) => {
      const res = await call(path, input);
      expect(res.status, JSON.stringify(res.data)).toBe(status);
      // Nor does a refusal say the number back.
      for (const secret of SECRETS) expect(JSON.stringify(res.data)).not.toContain(secret);
    };
    const create = german(legalEntityId, { country: 'SE', vatNumber: OWN });
    const { id } = await ok<{ id: string }>('finance.tax.registrations.create', create);
    await refused('finance.tax.registrations.create', create, 409);
    const wrong = { ...create, country: 'DE' };
    await refused('finance.tax.registrations.create', wrong, 422);
    const patch = { vatNumber: NEXT, validTo: '2030-12-31' };
    await ok('finance.tax.registrations.update', { id, expectedVersion: 1, patch });
    await refused('finance.tax.registrations.update', { id, expectedVersion: 1, patch }, 409);
    await ok('finance.tax.registrations.list', { legalEntityId });
    await ok('finance.tax.registrations.remove', { id });
    await ok('finance.tax.settings.set', { legalEntityId, expectedVersion: 1, offeredCodes: [] });
    const check = await ok('finance.vat.check', { vatNumber: BUYER, legalEntityId });
    expect(check).toMatchObject({ name: 'Berta Schulz', address: 'Lindenweg 7' });
    await ok('finance.vat.history', { vatNumber: BUYER });
    await refused('finance.vat.check', { vatNumber: `${BUYER}0`, legalEntityId }, 422);
    vies.reply = reply(500, 'Berta Schulz');
    await ok('finance.vat.check', { vatNumber: OWN, legalEntityId });

    const left = (await rows()).filter(({ row }) => !old.has(row));
    const kinds = new Set(left.map(({ id: table }) => table.replace('_v2', '')));
    expect([...kinds]).toEqual(expect.arrayContaining(['audit_log', 'outbox']));
    expect(left.filter(({ id: table }) => table.startsWith('audit_log'))).toHaveLength(7);
    const all = [...left.map(({ row }) => row), ...written].join('\n');
    for (const secret of SECRETS) expect(all, secret).not.toContain(secret);
  });
});
