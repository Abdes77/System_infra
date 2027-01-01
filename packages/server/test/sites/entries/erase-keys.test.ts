// By what an erasure finds the entries of a person (track TWS8, step S05; docs/contracts/permissions.md
// §6.2): the hashes of the e-mail and the phone of the lead (`leadKeys`). They never leave the change
// they are read in: not in a log line, not in an error, also when the database itself quotes one, not in
// what is reported, and not in an answer of any procedure that reads. That no audit row, no event and no
// other table holds one: ./erase-leaves.test.ts. A workspace of this file only.
import { inspect } from 'node:util';
import { contract, eachProcedure } from '@erp/api-contract';
import type { TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import { envelopeOf } from '../../../src/middleware/report.ts';
import { impl } from '../../../src/procedures/base.ts';
import { procedures } from '../../../src/procedures/index.ts';
import { personKeys } from '../../../src/sites/entries/keys.ts';
import { eraseSitePerson } from '../../../src/sites/index.ts';
import { testApp } from '../../../src/testing.ts';
import { crmWorkspace, objectOf, type Workspace } from '../../procedures/support.ts';
import { inChange } from '../seams-support.ts';
import { makeSite, setFeatures } from '../support.ts';
import { erase, expectErased, plant } from './erase-support.ts';
import { entriesOf, type LeadSide, send, someone, staffLead, work } from './lead-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  resetJobs();
  await closeJobsHarness();
  await closeConnections();
  vi.resetModules();
});

/** Every procedure of the contract that reads, with the key of its feature. */
const READS: { procedure: string; feature: string }[] = [];
eachProcedure(contract, (path, one) => {
  const { meta } = (one as unknown as { '~orpc': { meta: { effect: string; feature: string } } })[
    '~orpc'
  ];
  if (meta.effect === 'read') {
    READS.push({ procedure: path.join('.'), feature: meta.feature });
  }
});

let ws: Workspace;
let side: LeadSide;
beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  ws = await crmWorkspace();
  // Everything a procedure that reads belongs to is on, so that as many as can do answer.
  await setFeatures(ws.tenantId, Object.fromEntries(READS.map(({ feature }) => [feature, true])));
  const typeId = objectOf('record_type', 'lead').id;
  const field = (key: string) => objectOf('field', key, typeId).id;
  const t = { tenantId: ws.tenantId, target: 'tenant' } as LeadSide['t'];
  const ids = { name: field('name'), email: field('email'), phone: field('phone'), note: '' };
  // Nothing is set: the type is found by its keys.
  side = { t, db: ws.db, site: await makeSite(t), ids: { typeId, ...ids } };
}, 120_000);

const METHODS = ['log', 'info', 'warn', 'error', 'debug'] as const;
/** Everything that is logged during a test, as text. */
let logged: string[] = [];
beforeEach(() => {
  logged = [];
  const note = (...args: unknown[]): void => void logged.push(inspect(args, { depth: null }));
  for (const method of METHODS) vi.spyOn(console, method).mockImplementation(note);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const hashesOf = (who: { email: string; phone: string }): string[] => {
  const hashes = personKeys(ws.tenantId, who);
  expect(hashes).toHaveLength(2);
  return hashes;
};
const noneIn = (text: string, hashes: readonly string[], what: string): void => {
  for (const hash of hashes) expect(text.toLowerCase().includes(hash), what).toBe(false);
};

it('no log line and no answer of a procedure that reads holds one, before and after an erasure', async () => {
  const who = someone();
  const hashes = hashesOf(who);
  const lead = await staffLead(side, who);
  const [waits] = await plant(side, [{ person: who }, { person: who, suspect: true }]);
  const done = await send(side, { person: who });
  await work(side);

  const api = testApp().as(ws.members.admin.session, ws.host);
  const of = { typeId: lead.typeId, id: lead.id };
  const about: [string, unknown][] = [
    ['records.get', of],
    ['records.history', of],
    ['records.list', { typeId: lead.typeId }],
    ['records.search', { query: who.email }],
    ...hashes.map((query): [string, unknown] => ['records.search', { query }]),
    ['audit.list', { limit: 100 }],
    ['sites.list', undefined],
  ];
  const ask = async (): Promise<void> => {
    for (const [procedure, input] of about) {
      const { status, data } = await api.call(procedure, input);
      expect(status, `${procedure} ${JSON.stringify(data)}`).toBe(200);
      noneIn(JSON.stringify(data), hashes, procedure);
    }
    // Every other one that reads, as far as it answers without being told what about.
    let answered = 0;
    for (const { procedure } of READS) {
      const { status, data } = await api.call(procedure, {});
      if (status === 200) answered += 1;
      noneIn(JSON.stringify(data) ?? '', hashes, procedure);
    }
    expect(answered).toBeGreaterThan(50);
  };
  await ask();
  await erase(side, lead.id);
  await work(side);
  await expectErased(side, waits as string);
  await expectErased(side, done, 'done');
  await ask();
  noneIn(logged.join('\n'), hashes, 'log');
}, 120_000);

/** `tx`, whose search for the entries of a person fails with an error that quotes the first hash. */
const quoting = (tx: TenantWriteTx, seen: unknown[]): TenantWriteTx =>
  new Proxy(tx, {
    get(target, key) {
      if (key !== 'query') {
        const value = Reflect.get(target, key, target) as unknown;
        return typeof value === 'function' ? value.bind(target) : value;
      }
      return async (text: string, params: readonly unknown[]) => {
        // No hash is a uuid. As a number one in a hundred is refused with another code: too large.
        const wrong = text.includes('e.person_keys && ($4::text[]')
          ? text.replace('order by e.id', 'and ($4::text[])[1]::uuid is null order by e.id')
          : text;
        try {
          return await target.query(wrong, params);
        } catch (error) {
          // As the driver gives it: before anything is taken off.
          seen.push(inspect(error, { depth: null, showHidden: true }));
          throw error;
        }
      };
    },
  });

it('an erasure that fails in the database: no error, no report, no answer and no log line holds one', async () => {
  const who = someone();
  const hashes = hashesOf(who);
  const lead = await staffLead(side, who);
  await plant(side, [{ person: who }]);
  const before = await entriesOf(side);
  const seen: string[] = [];
  const reported: unknown[] = [];
  // The procedure that will erase a person is another track's: one stands in for it.
  const router = {
    ...procedures,
    branding: {
      get: impl.branding.get.handler(async () => {
        await inChange(side.t, (tx) => eraseSitePerson(quoting(tx, seen), lead.typeId, lead.id));
        return { name: 'x', logoUrl: null };
      }),
    },
  };
  const app = testApp({
    router: router as never,
    reportError: (error) => void reported.push(error),
  });
  const answer = await app.as(ws.members.admin.session, ws.host).call('branding.get', {});
  expect(answer.status).toBe(500);
  // The database did quote it, so the rest says something.
  expect(seen).toHaveLength(1);
  expect(hashes.some((hash) => seen[0]?.includes(hash))).toBe(true);

  noneIn(JSON.stringify(answer.data), hashes, 'answer');
  expect(reported).toHaveLength(1);
  const [error] = reported;
  expect(error).toMatchObject({ code: '22P02' });
  noneIn(inspect(error, { depth: null, showHidden: true }), hashes, 'error');
  noneIn(envelopeOf(error, newId(), 'https://key@errors.example.test/1'), hashes, 'report');
  noneIn(logged.join('\n'), hashes, 'log');
  expect(await entriesOf(side)).toEqual(before);
}, 60_000);
