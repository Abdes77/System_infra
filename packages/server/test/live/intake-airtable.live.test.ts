// The live check of the source `airtable` (Q40.272): the test of a connection as a sign-in and as a
// pasted token, the account, the list of objects, the fields and one page of some objects and one
// page of files, through the real gate and the real runner, and then the facts that
// autobuild/reports/TIMPVAS01.md lists as "Not confirmed", asked of Airtable itself. It only reads
// (every request is a GET), and prints counts, statuses, lengths, our own codes and the names of a
// few answer headers: never a token, a value, a name or an id.
//
// IT MUST NOT BE RUN BEFORE AIRTABLE'S TERMS ARE ANSWERED (docs/HUMAN_TODO.md, 12.TIMPVA-1): they
// ask a competing service for written consent first, and forbid an integration a user's personal
// access token. Nobody has run it with a token.
//
// Run with `INTAKE_AIRTABLE_TOKEN=... pnpm test:live intake-airtable`: any bearer token of a test
// account of our own with a test base; better one from the sign-in, since the terms speak against
// personal ones. Skipped without it. It needs the local database (`pnpm db:setup`): the token is
// sealed there in two connections of a tenant made for the run, one of each connector, removed at
// the end. The one variable holds one token, so the test of the sign-in connection is a real test
// of a sign-in only with a token from the sign-in, and that of the other connection of a pasted
// token only with a pasted one: run it once with each to have both.
//
// The test base should have at most five tables and a formula that fails for some record. For the
// formula on the two times its largest table should have 10 to 100 records, so that one page shows
// them all: the newest never edited after it was made, the oldest edited after the newest was made.
// Then both must come (`old 1, new 1`), and nothing for a time a day ahead.
import { writeSync } from 'node:fs';
import type { ConfigObject, Json, JsonObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { type Actor, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature } from '@erp/db/testing';
import { EgressError, type EgressResponse, egressFromEnv } from '@erp/egress';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { egress, setEgressForTests } from '../../src/adapters/egress.ts';
import { createConnection, removeConnection, storeTokens } from '../../src/connectors/index.ts';
import {
  AIRTABLE_HOST,
  airtableProblem,
  airtableSignin,
} from '../../src/connectors/types/airtable.ts';
import {
  askSource,
  getIntakeSource,
  joinFields,
  type OpenSource,
  type Outcome,
  openSource,
  type Paged,
  readPage,
  type SourceField,
  type SourceObject,
} from '../../src/intake/sources/index.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const token = process.env.INTAKE_AIRTABLE_TOKEN;
if (!token) {
  writeSync(2, 'live intake-airtable: skipped, INTAKE_AIRTABLE_TOKEN is not set\n');
}

const API = `https://${AIRTABLE_HOST}/v0`;
const SCOPES = airtableSignin.oauth?.scopes ?? [];
const FEATURES = [
  'connectors.core',
  'connectors.oauth',
  'intake.airtable',
  'intake.airtable_token',
];
/** Bounds on what is read; a Free workspace has 1,000 calls a month. */
const MOST_OBJECT_PAGES = 10;
const MOST_TABLES = 5;
const MOST_FORMULA_PAGES = 3;
/** A table that is not there, well formed. */
const NO_TABLE = 'tbl00000000000000';

const say = (line: string) => writeSync(2, `live intake-airtable: ${line}\n`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The pattern of an offset, as the operation itself checks it. */
const OFFSET = new RegExp(
  airtableSignin.operations
    .find((operation) => operation.key === 'import_page')
    ?.input.find((field) => field.name === 'offset')?.pattern ?? '(?!)',
);

/** How many `\u` escapes of a text spell a sign a bearer token may hold. */
function spelled(text: string): number {
  // A pair of backslashes is one written backslash, so what follows it is no escape.
  const escapes = text.replaceAll('\\\\', '').matchAll(/\\u00([0-9a-fA-F]{2})/g);
  return [...escapes].filter(([, hex = '']) =>
    /[A-Za-z0-9._~+/=-]/.test(String.fromCharCode(Number.parseInt(hex, 16))),
  ).length;
}

interface Answer {
  status: number;
  headers: Record<string, string>;
  body: JsonObject;
}
interface Listed {
  id: string;
  createdTime?: string;
  fields?: JsonObject;
}
const recordsOf = (answer: Answer): Listed[] =>
  Array.isArray(answer.body.records) ? (answer.body.records as unknown as Listed[]) : [];
const idsOf = (answer: Answer): string =>
  recordsOf(answer)
    .map((record) => record.id)
    .join();
/** In the same order; `sameSet`: in any. */
const same = (a: Answer, b: Answer): number => Number(idsOf(a) === idsOf(b));
const sameSet = (a: Answer, b: Answer): number => {
  const sorted = (answer: Answer) => idsOf(answer).split(',').sort().join();
  return Number(sorted(a) === sorted(b));
};

/** A time as the formula is to be asked with: in UTC or at +02:00, with or without milliseconds. */
function written(time: number, millis: boolean, zone: boolean): string {
  const shifted = new Date(time + (zone ? 7_200_000 : 0)).toISOString();
  const text = millis ? shifted.slice(0, 23) : shifted.slice(0, 19);
  return `${text}${zone ? '+02:00' : 'Z'}`;
}

describe.skipIf(!token)('live intake-airtable', () => {
  const removals: (() => Promise<void>)[] = [];

  afterAll(async () => {
    // Each by itself: one that fails must not leave the token of the other one behind.
    const gone = await Promise.allSettled(removals.map((remove) => remove()));
    setEgressForTests(null);
    expect(gone.filter(({ status }) => status === 'rejected').length).toBe(0);
  });

  it('tests both connections, reads a little of everything and asks what is not confirmed', async () => {
    const source = getIntakeSource('airtable');
    if (source === undefined) throw new Error('the source airtable is not registered');

    // The test environment writes connector calls into a folder; here they must leave.
    setEgressForTests(egressFromEnv(process.env));
    const tag = newId().replaceAll('-', '').slice(-10);
    const email = `owner${tag}@example.test`;
    const tenant = await seedTenant({
      subdomain: `live${tag}`,
      plan: `plan${tag}`,
      users: [email],
    });
    for (const key of FEATURES) await grantTenantFeature(tenant.tenantId, key);
    const db = getTenantDb(tenant.tenantId);
    const session = await signInAs(email, tenant.host);
    const actor: Actor = { userId: session.userId, staffId: null, requestId: `req-${tag}` };
    // Who may press the test of a connection.
    const role = {
      id: newId(),
      kind: 'role',
      key: 'x_live',
      rev: 1,
      body: { name: { en: 'Live check' }, grants: { 'config.edit.workflows': true }, rules: {} },
    } as ConfigObject;
    await commitVersion(db, actor, {
      source: 'provision',
      expectedVersion: null,
      pins: [],
      doc: { schemaVersion: 1, objects: [role] },
    });
    await setUserRoles(db, actor, session.userId, [role.id]);

    const failures: string[] = [];
    const failed = (what: string, code: string | number) => {
      failures.push(`${what}: ${code}`);
      say(`${what}: failed, ${code}`);
    };

    // ---------- connections.test, as a sign-in and as a pasted token ----------

    const connections = { airtable_signin: newId(), airtable: newId() };
    for (const [connector, id] of Object.entries(connections)) {
      const secrets: Record<string, string> =
        connector === 'airtable' ? { token: token as string } : {};
      await createConnection(
        db,
        actor,
        { id, key: `k_${connector}`, name: 'Live check', connector, settings: {}, secrets },
        { features: FEATURES },
      );
      removals.push(() => removeConnection(db, actor, id));
    }
    await storeTokens(db, actor, {
      connectionId: connections.airtable_signin,
      flow: 'code',
      // No refresh token and no end, so that nothing is ever sent to the token endpoint.
      tokens: { accessToken: token as string, expiresAt: null, scopes: [...SCOPES] },
      kind: 'connect',
    });
    const keeper = testApp().as(session, tenant.host);
    for (const [connector, id] of Object.entries(connections)) {
      const { status, data } = await keeper.call('connections.test', { id });
      const { ok, code } = (data ?? {}) as { ok?: boolean; code?: string };
      say(
        `connections.test ${connector}: procedure ${status}, ok ${Number(ok)}, ${code ?? 'no code'}`,
      );
      if (ok !== true) failed(`connections.test ${connector}`, code ?? status);
    }

    // ---------- the source through the runner ----------

    const opened = await openSource(db, actor, {
      connectionId: connections.airtable_signin,
      source,
      features: FEATURES,
    });
    if (!opened.ok) throw new Error(`openSource: ${opened.code}`);
    const open: OpenSource = opened.value;
    /** What whoever asks for a list waits between two pages (`maxCalls` times `minIntervalMs`). */
    const listWait = source.pace.maxCalls * source.pace.minIntervalMs;

    const account = await askSource(open, 'account', {});
    // Without an account the token is no good, and nothing else is tried.
    if (!account.ok) throw new Error(`account: ${account.code}`);
    say(`account: id ${Number(account.value.id !== null)}`);

    const keys: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      await sleep(listWait);
      const got: Outcome<Paged<SourceObject>> = await askSource(open, 'objects', {
        cursor,
        params: {},
      });
      if (!got.ok) {
        failed('objects', got.code);
        break;
      }
      keys.push(...got.value.items.map((item) => item.key));
      for (const { code, count } of got.value.notices ?? []) say(`objects: ${code} ${count}`);
      cursor = got.value.cursor;
      pages += 1;
    } while (cursor !== null && pages < MOST_OBJECT_PAGES);
    say(`objects: ${keys.length}, pages ${pages}, more ${Number(cursor !== null)}`);

    for (const [n, key] of keys.slice(0, MOST_TABLES).entries()) {
      await sleep(listWait);
      const got = await askSource(open, 'fields', { object: key, cursor: null, params: {} });
      if (!got.ok) {
        failed(`fields of table ${n}`, got.code);
        continue;
      }
      const { fields, notices } = joinFields([got.value]);
      say(`fields of table ${n}: ${fields.length}`);
      for (const { code, count } of notices) say(`fields of table ${n}: ${code} ${count}`);
      await sleep(source.pace.minIntervalMs);
      await onePage(n, key, fields);
    }

    async function onePage(n: number, object: string, fields: SourceField[]): Promise<void> {
      const answer = await readPage(open, {
        object,
        fields,
        cursor: null,
        params: {},
        size: source?.pace.pageSize ?? 1,
        since: null,
      });
      if (!answer.ok) return failed(`page of table ${n}`, answer.code);
      const { table, ids, cursor: next, notices = [] } = answer.value.page;
      const filled = table.columns.filter((_, i) =>
        table.rows.some((row) => (row[i] ?? '') !== ''),
      ).length;
      say(
        `page of table ${n}: rows ${ids.length}, columns ${table.columns.length}, ` +
          `filled ${filled}, cut cells ${answer.value.cutCells}, more ${Number(next !== null)}`,
      );
      for (const { code, count } of notices) say(`page of table ${n}: ${code} ${count}`);
    }

    await sleep(listWait);
    const files = await askSource(open, 'files', { cursor: null, params: {} });
    if (files.ok) say(`files, first page: ${files.value.items.length}`);
    else failed('files', files.code);

    // ---------- what is not confirmed: GET requests of the test's own, through the gate ----------

    let calls = 0;
    let escapes = 0;
    const limitHeaders = new Set<string>();
    /** One GET. A status of 400 and more is an answer; only a call that never came is `null`. */
    async function ask(what: string, path: string, query: [string, string][] = []) {
      await sleep(source?.pace.minIntervalMs ?? 500);
      const params = new URLSearchParams(query);
      let response: EgressResponse;
      calls += 1;
      try {
        response = await egress().request(
          {
            method: 'GET',
            url: `${API}${path}${params.size > 0 ? `?${params}` : ''}`,
            headers: { authorization: 'Bearer {{secret:token}}' },
            secrets: { token: token as string },
          },
          { hosts: [AIRTABLE_HOST], timeoutMs: 15_000, maxResponseBytes: 4_194_304 },
        );
      } catch (error) {
        failed(what, error instanceof EgressError ? error.code : 'error');
        return null;
      }
      for (const name of Object.keys(response.headers)) {
        if (/limit|remaining|retry/i.test(name)) limitHeaders.add(name);
      }
      const text = new TextDecoder().decode(response.body);
      escapes += spelled(text);
      let body: Json = null;
      try {
        body = JSON.parse(text);
      } catch {
        // A page for a browser; the status is printed.
      }
      const object = body !== null && typeof body === 'object' && !Array.isArray(body);
      return {
        status: response.status,
        headers: response.headers,
        body: object ? body : {},
      } as Answer;
    }
    /** As `ask`; anything but a 200 is a failure of the check. */
    async function asked(what: string, path: string, query: [string, string][] = []) {
      const answer = await ask(what, path, query);
      if (answer === null) return null;
      if (answer.status !== 200) {
        failed(what, airtableProblem(answer.status, answer.body) ?? answer.status);
        return null;
      }
      return answer;
    }

    await asked('whoami', '/meta/whoami');
    // The names of bases, tables and fields are where an escape is likeliest; a list that holds one
    // gives the source no table at all, so the list is asked for here too.
    const bases = await asked('bases', '/meta/bases');
    const [listed] = Array.isArray(bases?.body.bases) ? bases.body.bases : [];
    const { id: baseId } = (listed ?? {}) as { id?: Json };
    if (typeof baseId === 'string') await asked('tables', `/meta/bases/${baseId}/tables`);

    /** A page of records by field id, as the source asks for one. */
    const byId = (size: string): [string, string][] => [
      ['pageSize', size],
      ['returnFieldsByFieldId', 'true'],
    ];

    // The table with the most records among the first ones.
    let table = '';
    let first: Answer | null = null;
    const computed: Listed[] = [];
    for (const key of keys.slice(0, MOST_TABLES)) {
      const [base = '', id = ''] = key.split(':');
      const answer = await asked('records', `/${base}/${id}`, [['returnFieldsByFieldId', 'true']]);
      if (answer === null) continue;
      computed.push(...recordsOf(answer));
      if (first === null || recordsOf(answer).length > recordsOf(first).length) {
        table = `/${base}/${id}`;
        first = answer;
      }
    }

    // How a computed cell in error looks: the names of its members, never a value.
    const errorForms = new Set<string>();
    for (const value of computed.flatMap((record) => Object.values(record.fields ?? {}))) {
      for (const item of Array.isArray(value) ? value : [value]) {
        if (item === null || typeof item !== 'object' || Array.isArray(item)) continue;
        if ('error' in item || 'specialValue' in item) {
          errorForms.add(Object.keys(item).sort().join('+'));
        }
      }
    }
    say(`cells in error: forms ${errorForms.size}, members ${[...errorForms].join(' ') || 'none'}`);

    if (first === null) failed('records', 'no table to ask');
    else {
      // The order of two reads of one page.
      const again = await asked('records again', table, [['returnFieldsByFieldId', 'true']]);
      if (again !== null) {
        say(`two reads: same order ${same(first, again)}, same records ${sameSet(first, again)}`);
      }

      // One offset asked twice, and with another page size.
      const start = await asked('first page of two', table, byId('2'));
      const offset = start?.body.offset;
      if (typeof offset !== 'string') say('offset: none, the table has no second page of two');
      else {
        say(`offset: length ${offset.length}, pattern takes it ${Number(OFFSET.test(offset))}`);
        const at = (size: string): [string, string][] => [...byId(size), ['offset', offset]];
        const one = await asked('offset, once', table, at('2'));
        // A refusal of the second one is an answer: the table is then read anew.
        const two = await ask('offset, twice', table, at('2'));
        if (one !== null && two !== null) {
          say(
            `offset twice: status ${two.status}, records ${recordsOf(one).length} and ` +
              `${recordsOf(two).length}, same order ${same(one, two)}, ` +
              `same records ${sameSet(one, two)}`,
          );
        }
        const other = await ask('offset, another size', table, at('1'));
        if (other !== null && one !== null) {
          const head = recordsOf(one)[0]?.id;
          say(
            `offset with another size: status ${other.status}, ` +
              `records ${recordsOf(other).length}, ` +
              `same first record ${Number(head !== undefined && recordsOf(other)[0]?.id === head)}`,
          );
        }
      }

      const [, base = ''] = table.split('/');
      const missing = await ask('missing table', `/${base}/${NO_TABLE}`);
      if (missing !== null) say(`missing table: status ${missing.status}`);

      // The formula on the two times, which no operation takes.
      const byTime = recordsOf(first)
        .flatMap((record) => {
          const time = Date.parse(record.createdTime ?? '');
          return Number.isNaN(time) ? [] : [{ id: record.id, time }];
        })
        .sort((a, b) => a.time - b.time);
      const old = byTime[0];
      const fresh = byTime.at(-1);
      const blank = await ask('never edited', table, [
        ['filterByFormula', 'LAST_MODIFIED_TIME()=BLANK()'],
        ...byId('100'),
      ]);
      const never = blank === null ? undefined : recordsOf(blank)[0]?.id;
      say(
        `never edited: status ${blank?.status ?? 'none'}, ` +
          `records ${blank === null ? 0 : recordsOf(blank).length}`,
      );
      if (old === undefined || fresh === undefined) failed('formula', 'no record with a time');
      else {
        const forms: [string, number, boolean, boolean][] = [];
        for (const zone of [false, true]) {
          for (const millis of [false, true]) {
            const kind = `${millis ? 'milliseconds' : 'seconds'}, ${zone ? 'zone' : 'UTC'}`;
            forms.push([`just before the new one, ${kind}`, fresh.time - 1_000, millis, zone]);
          }
        }
        // Nothing may come after this one: it tells whether the formula filters at all.
        forms.push(['a day ahead, seconds, UTC', Date.now() + 86_400_000, false, false]);
        for (const [what, time, millis, zone] of forms) {
          const since = written(time, millis, zone);
          const after = (field: string) => `IS_AFTER(${field}(), DATETIME_PARSE("${since}"))`;
          const formula = `OR(${after('LAST_MODIFIED_TIME')}, ${after('CREATED_TIME')})`;
          const found: string[] = [];
          let offset: string | undefined;
          let status = 0;
          let pages = 0;
          do {
            const answer = await ask(`formula, ${what}`, table, [
              ['filterByFormula', formula],
              ...byId('100'),
              ...(offset === undefined ? [] : [['offset', offset] as [string, string]]),
            ]);
            if (answer === null) break;
            status = answer.status;
            found.push(...recordsOf(answer).map((record) => record.id));
            offset = typeof answer.body.offset === 'string' ? answer.body.offset : undefined;
            pages += 1;
          } while (offset !== undefined && pages < MOST_FORMULA_PAGES);
          const came = (id: string | undefined) =>
            id === undefined ? 'unknown' : Number(found.includes(id));
          say(
            `formula, ${what}: status ${status}, records ${found.length}, ` +
              `old ${came(old.id)}, new ${came(fresh.id)}, never edited ${came(never)}, ` +
              `more ${Number(offset !== undefined)}`,
          );
        }
      }
    }

    say(`answer headers about limits: ${[...limitHeaders].sort().join(' ') || 'none'}`);
    say(`escaped signs of a token in answers: ${escapes}`);
    say(`own requests: ${calls}`);

    expect(failures).toEqual([]);
  }, 600_000);
});
