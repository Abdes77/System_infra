// The cleaning of what an operation read (repairs 7 of chain F, fault 4): `callConnector` built its
// search for the secrets anew for every text of an answer, so a page of thousands of cells held the
// one thread for seconds. It is built once now. Here the cleaning of before is written out again
// (`before`) and thousands of generated texts, with every written form of the secret whole, cut,
// doubled and overlapping, must come out exactly as they did; and the time must not be that of a
// search per text. `call.test.ts` holds the cases by name.
import type { Json } from '@erp/config';
import type { Actor, TenantDb } from '@erp/db';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { type Egress, redactSecrets } from '@erp/egress';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { callConnector, createConnection, defineConnector } from '../../src/connectors/index.ts';
import { seedTenant } from '../../src/testing.ts';

const HOST = 'api.clean-linear.example.test';
const FEATURES = ['connectors.core', 'connectors.http'];
/** Characters that JSON, URLs and Latin-1 each write another way, and an overlap with itself. */
const SECRET = 'ab/"\\é+ab ü=Ω-planted-ab/"';
const LONG = Array.from({ length: 500 }, (_, i) => `${i.toString(36)}/é"`).join('');

let read: Json = {};
defineConnector({
  key: 'cleanlinear_out',
  feature: 'connectors.http',
  nameKey: 'connectors:cleanlinear.name',
  hosts: { fixed: [HOST] },
  settings: [],
  secrets: [{ name: 'token', labelKey: 'connectors:cleanlinear.token' }],
  operations: [
    {
      key: 'get',
      labelKey: 'connectors:cleanlinear.get',
      input: [],
      output: [],
      build: () => ({ method: 'GET', url: `https://${HOST}/v1/page` }),
      read: () => read as Record<string, Json>,
    },
  ],
  cleanSecrets: (values) => (values.token ? [values.token] : []),
});

/** The forms the cleaning of a named value looks for, written out here on purpose. */
function formsOf(value: string): string[] {
  const json = JSON.stringify(value).slice(1, -1);
  const forms = [value, json, json.replaceAll('/', '\\/')];
  for (const encode of [encodeURI, encodeURIComponent]) forms.push(encode(value));
  return [...forms, ...forms.map((f) => Buffer.from(f, 'utf8').toString('latin1'))];
}

/** The cleaning as it was: a search of its own for every text. */
const before = (value: string) => {
  const forms = Object.fromEntries(formsOf(value).map((form, i) => [`f${i}`, form]));
  return (text: string) => redactSecrets(text, forms);
};

let db: TenantDb;
let actor: Actor;

/** What a call gives of `cells` on a connection with the token `token`. */
async function cleaned(token: string, cells: string[]): Promise<Json> {
  const id = newId();
  const key = `c_${id.replaceAll('-', '').slice(-10)}`;
  const at = { id, key, name: 'Clean', connector: 'cleanlinear_out', settings: {} };
  await createConnection(db, actor, { ...at, secrets: { token } }, { features: FEATURES });
  read = { cells };
  const got = await callConnector(db, actor, {
    connectionId: id,
    operation: 'get',
    input: {},
    source: 'test',
    features: FEATURES,
  });
  if (!got.ok) throw new Error(got.code);
  return got.output.cells as Json;
}

beforeAll(async () => {
  const gate = {
    check: () => ({ ok: true }),
    request: async () => ({
      status: 200,
      headers: {},
      body: new Uint8Array(),
      ms: 1,
      call: { method: 'GET', host: HOST, path: '/v1/page' },
    }),
  };
  setEgressForTests(gate as unknown as Egress);
  const tag = newId().replaceAll('-', '').slice(-10);
  const owner = `owner${tag}@example.test`;
  const tenant = await seedTenant({ subdomain: `cl${tag}`, plan: `plan${tag}`, users: [owner] });
  db = getTenantDb(tenant.tenantId);
  actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: `req-${tag}` };
}, 60_000);

afterAll(() => setEgressForTests(null));

it('gives for every generated text exactly what a search per text gave', async () => {
  // A small generator of its own, so a red run says the same twice.
  let seed = 20261225;
  const below = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  const forms = formsOf(SECRET);
  const piece = (): string => {
    const form = forms[below(forms.length)] as string;
    const cut = below(form.length + 1);
    return [
      form,
      form.slice(0, cut),
      form.slice(cut),
      form + form.slice(cut),
      form.slice(0, cut) + form,
      ['x', ' ', '"', '\\', '/', 'ab', 'é', '\u0000', '\ue000', '%', '7'][below(11)] as string,
    ][below(6)] as string;
  };
  const texts = Array.from({ length: 4_000 }, () =>
    Array.from({ length: 1 + below(5) }, piece).join(''),
  );
  const was = before(SECRET);
  const expected = texts.map(was);
  const got = (await cleaned(SECRET, texts)) as string[];
  expect(got).toEqual(expected);
  // The generator did write the secret, and no form of it came through.
  expect(expected.filter((text) => text.includes('[secret]')).length).toBeGreaterThan(2_000);
  for (const form of forms) expect(got.filter((text) => text.includes(form))).toEqual([]);
});

it('takes a small part of the time a search per text takes', async () => {
  const cells = Array.from({ length: 1_000 }, (_, i) => `cell ${i} of a page`);
  cells[234] = `a ${LONG} b`;
  const was = before(LONG);
  let from = performance.now();
  const expected = cells.map(was);
  const slow = performance.now() - from;
  from = performance.now();
  const got = await cleaned(LONG, cells);
  const now = performance.now() - from;
  expect(got).toEqual(expected);
  expect(now).toBeLessThan(slow / 3);
}, 120_000);
