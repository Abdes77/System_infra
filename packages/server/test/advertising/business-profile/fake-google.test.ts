// The fake of Google itself (step TADQS03b): the later steps judge the reading job by it, so what it
// answers is held here, asked as Google is asked, through the gate.
import type { EgressResponse } from '@erp/egress';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { googleBusiness } from '../../../src/connectors/index.ts';
import { answerById } from './cases/cases.ts';
import { type FakeGoogle, harbourBikes, startFakeGoogle } from './fake-google.ts';

const INFORMATION = 'https://mybusinessbusinessinformation.googleapis.com/v1';
const ACCOUNTS = 'https://mybusinessaccountmanagement.googleapis.com/v1';
const LOCATIONS = `${INFORMATION}/accounts/100000000000000000001/locations`;
const FACTS = `${INFORMATION}/locations/4711000000000000001`;

let google: FakeGoogle;
let token: string;

const ask = (url: string, accessToken = token, method: 'GET' | 'PATCH' = 'GET') =>
  google.vendor.gate.request(
    { method, url, headers: { authorization: `Bearer ${accessToken}` } },
    { hosts: [new URL(url).hostname], ports: [443] },
  );
const textOf = (res: EgressResponse) => Buffer.from(res.body).toString('utf8');
const json = async (answer: Promise<EgressResponse>) => {
  const res = await answer;
  return { status: res.status, body: JSON.parse(textOf(res)) };
};
const recorded = (id: string) => ({ status: answerById(id).status, body: answerById(id).body });

beforeAll(async () => {
  google = await startFakeGoogle();
  google.vendor.stubClientEnv(googleBusiness);
  token = (await google.signIn()).accessToken;
});
beforeEach(() => {
  google.clear();
  google.person = harbourBikes();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await google?.close();
});

describe('what a person sees', () => {
  it('accounts, locations and one location, only the members the mask names', async () => {
    expect(await json(ask(`${ACCOUNTS}/accounts`))).toEqual(recorded('accounts-one'));
    const listed = await json(ask(`${LOCATIONS}?readMask=name,title`));
    expect(listed.body.locations).toEqual([
      { name: 'locations/4711000000000000003', title: 'Harbour Bikes (copy)' },
      { name: 'locations/4711000000000000001', title: 'Harbour Bikes' },
    ]);
    const { name, profile } = recorded('location-full').body as Record<string, unknown>;
    expect(await json(ask(`${FACTS}?readMask=name,profile`))).toEqual({
      status: 200,
      body: { name, profile },
    });
    expect(google.counts).toEqual({ list_accounts: 1, list_locations: 1, get_location: 1 });
  });

  it('each token its own person, and every other live token the common one', async () => {
    const other = harbourBikes();
    other.accounts = [{ name: 'accounts/7' }];
    const { accessToken } = await google.signIn(other);
    const accounts = async (t?: string) => (await json(ask(`${ACCOUNTS}/accounts`, t))).body;
    expect(await accounts(accessToken)).toEqual({ accounts: [{ name: 'accounts/7' }] });
    expect(await accounts()).toEqual(recorded('accounts-one').body);
    expect(await json(ask(`${ACCOUNTS}/accounts`, 'dead'))).toEqual(recorded('error-401'));
  });

  it('pages: a full one names the next, the last one none, an empty list is left out', async () => {
    const name = (n: number) => ({ name: `accounts/${n + 1}` });
    google.person.accounts = Array.from({ length: 21 }, (_, n) => name(n));
    google.person.locations = { '1': [] };
    const first = await json(ask(`${ACCOUNTS}/accounts?pageSize=500`));
    expect(first.body.accounts).toHaveLength(20);
    expect(first.body.nextPageToken).toBe('accounts-page-2');
    expect(await json(ask(`${ACCOUNTS}/accounts?pageToken=accounts-page-2`))).toEqual({
      status: 200,
      body: { accounts: [name(20)] },
    });
    for (const wrong of ['accounts-page-3', 'locations-page-2', 'x']) {
      expect(await json(ask(`${ACCOUNTS}/accounts?pageToken=${wrong}`))).toEqual(
        recorded('error-400'),
      );
    }
    const none = await json(ask(`${INFORMATION}/accounts/1/locations?readMask=name`));
    expect(none).toEqual({ status: 200, body: {} });
  });

  it('refuses a read without a mask, and does not find what the person does not see', async () => {
    expect(await json(ask(LOCATIONS))).toEqual(recorded('error-400'));
    expect(await json(ask(`${INFORMATION}/locations/9?readMask=name`))).toEqual(
      recorded('error-404'),
    );
    expect(await json(ask(`${INFORMATION}/accounts/9/locations?readMask=name`))).toEqual(
      recorded('error-404'),
    );
  });

  it('counts another method, host or path as a stray', async () => {
    await ask(FACTS, token, 'PATCH');
    await ask(`${ACCOUNTS}/locations/4711000000000000001?readMask=name`);
    await ask(`${FACTS}/reviews`);
    expect(google.strays.map((r) => `${r.method} ${r.path}`)).toEqual([
      'PATCH /v1/locations/4711000000000000001',
      'GET /v1/locations/4711000000000000001',
      'GET /v1/locations/4711000000000000001/reviews',
    ]);
    expect(google.counts).toEqual({ list_accounts: 0, list_locations: 0, get_location: 0 });
  });
});

describe('answers on demand', () => {
  it('come in their order, once each, and only for their operation', async () => {
    google.next({ operation: 'get_location', status: 503, body: { a: 1 } });
    google.next({ operation: 'list_accounts', answer: 'accounts-two' });
    google.next({ operation: 'get_location', raw: 'null' });
    const read = `${FACTS}?readMask=name`;
    expect(await json(ask(read))).toEqual({ status: 503, body: { a: 1 } });
    expect(await json(ask(read))).toEqual({ status: 200, body: null });
    expect((await json(ask(read))).body).toEqual({ name: 'locations/4711000000000000001' });
    expect(await json(ask(`${ACCOUNTS}/accounts`))).toEqual(recorded('accounts-two'));
  });

  it('a cut answer is the good one up to its middle', async () => {
    google.next({ operation: 'list_accounts', cut: true });
    const cut = textOf(await ask(`${ACCOUNTS}/accounts`));
    const whole = textOf(await ask(`${ACCOUNTS}/accounts`));
    expect(cut).toBe(whole.slice(0, Math.floor(whole.length / 2)));
    expect(cut).not.toBe('');
  });
});

describe('time', () => {
  it('the hook is called at each request, before its answer', async () => {
    const seen: unknown[] = [];
    google.onRequest = (request) => {
      seen.push(request);
      // What the hook changes shows in the answer.
      google.person.accounts = [{ name: `accounts/${request.nth}` }];
    };
    await ask(`${ACCOUNTS}/accounts`);
    const second = await json(ask(`${ACCOUNTS}/accounts`));
    expect(second.body.accounts).toEqual([{ name: 'accounts/2' }]);
    expect(seen).toEqual(
      [1, 2].map((nth) => ({ operation: 'list_accounts', nth, accessToken: token })),
    );
  });

  it('a held answer comes when the test releases it, and holds no other', async () => {
    const held = google.hold('list_accounts');
    let answered = false;
    const first = ask(`${ACCOUNTS}/accounts`).then((res) => {
      answered = true;
      return res;
    });
    await held.reached;
    expect((await ask(`${ACCOUNTS}/accounts`)).status).toBe(200);
    expect(answered).toBe(false);
    held.release();
    expect((await first).status).toBe(200);
  });

  it('clear lets a held answer go, also one whose request already waits', async () => {
    const held = google.hold('list_accounts');
    const waiting = ask(`${ACCOUNTS}/accounts`);
    await held.reached;
    google.clear();
    expect((await waiting).status).toBe(200);
  });
});
