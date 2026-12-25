// What a stranger learns at the sign-in of /signup and /signup/done (track TUI08, reading of the
// sign-in): the code routes answer an address with an account, one without and one with a signup
// waiting alike, whatever the state of its codes; a code signs in only the address it was made for;
// and `signup.status` and `signup.verify` give one "not found" for another person's signup, an
// unknown id and a malformed one. The times are measured in the step's report, not held here.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { authRouter, createAuth, findOrCreateUser } from '../../src/auth/index.ts';
import { CODES_PER_ADDRESS } from '../../src/auth/rate-limit.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import {
  APP_HOST,
  ensureCrmTemplate,
  ensureStandardPlan,
  type SignupRig,
  signupRig,
  unique,
} from './support.ts';

let rig: SignupRig;
let router: ReturnType<typeof authRouter>;
/** The newest code made for each address. */
const codes = new Map<string, string>();
const savedInbox = process.env.FAKE_INBOX_DIR;

beforeAll(async () => {
  // A private inbox: another run's pruning of the shared `.tmp/inbox` must not remove a code
  // between its write and its read.
  process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'erp-inbox-answers-'));
  await ensureStandardPlan();
  await ensureCrmTemplate();
  rig = await signupRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  // After the stand-in's address is set: the instance keeps the Stripe client it is built with.
  router = authRouter(createAuth({ sendCode: async (m) => void codes.set(m.email, m.code) }));
});
afterAll(async () => {
  if (savedInbox === undefined) delete process.env.FAKE_INBOX_DIR;
  else process.env.FAKE_INBOX_DIR = savedInbox;
  vi.unstubAllEnvs();
  await rig?.close();
});

/** A person with an account, signed in on the app host. */
async function visitor(): Promise<{ email: string; session: TestSession }> {
  const email = `${unique('known')}@example.test`;
  await findOrCreateUser(email);
  return { email, session: await signInAs(email, APP_HOST) };
}
const nobody = (): string => `${unique('nobody')}@example.test`;

const call = (session: TestSession | null, procedure: string, input: unknown) =>
  testApp().as(session, APP_HOST).call(procedure, input);

/** Starts a signup that waits for its payment; its id. */
async function startedBy(session: TestSession): Promise<string> {
  const res = await call(session, 'signup.start', {
    workspaceName: 'Payer Ltd',
    seats: 2,
    subdomain: unique('p'),
  });
  expect(res.status).toBe(200);
  return (res.data as { signupId: string }).signupId;
}

let requests = 0;
/**
 * A code route as the host hands it on, each request from its own client address, so that only the
 * counts of the mail address are met.
 */
function authPost(path: string, body: unknown): Promise<Response> {
  requests += 1;
  const from = (crypto.getRandomValues(new Uint8Array(1))[0] ?? 0) % 250;
  return router.fetch(
    new Request(`https://${APP_HOST}/api/auth${path}`, {
      method: 'POST',
      headers: {
        origin: `https://${APP_HOST}`,
        'content-type': 'application/json',
        'x-forwarded-for': `10.77.${from}.${requests % 250}`,
      },
      body: JSON.stringify(body),
    }),
  );
}
const send = (email: string) =>
  authPost('/email-otp/send-verification-otp', { email, type: 'sign-in' });
const enter = (email: string, otp: string | undefined) =>
  authPost('/sign-in/email-otp', { email, otp });
const wrongFor = (email: string): string => (codes.get(email) === '000000' ? '111111' : '000000');

/** Everything of an answer a caller can compare. */
async function answer(sent: Promise<Response>) {
  const res = await sent;
  const headers = [...res.headers.keys()].sort();
  return { status: res.status, body: await res.text(), headers };
}

describe('the code routes tell nothing about an address', () => {
  it('a code: with an account, without one, with a signup waiting', async () => {
    const known = await visitor();
    const waiting = await visitor();
    await startedBy(waiting.session);
    const unknown = nobody();
    const said = await answer(send(unknown));
    expect(said).toMatchObject({ status: 200, body: '{"success":true}' });
    expect(await answer(send(known.email))).toEqual(said);
    expect(await answer(send(waiting.email))).toEqual(said);
    // Each of them was made a code.
    for (const email of [known.email, waiting.email, unknown]) {
      expect(codes.get(email)).toMatch(/^\d{6}$/);
    }
  });

  it('the code above the limit of an hour', async () => {
    const known = await visitor();
    const unknown = nobody();
    for (let i = 0; i < CODES_PER_ADDRESS.max; i += 1) {
      const said = await answer(send(unknown));
      expect(said.status).toBe(200);
      expect(await answer(send(known.email))).toEqual(said);
    }
    const refused = await answer(send(unknown));
    expect(refused.status).toBe(429);
    expect(await answer(send(known.email))).toEqual(refused);
  });

  it('what is no address is refused as such, before anything is looked up', async () => {
    // New ones each time: these are counted like addresses, for an hour, also over several runs.
    const said = await answer(send(unique('not-an-address')));
    expect(said.status).toBe(400);
    expect(await answer(send(`${unique('nobody')}@`))).toEqual(said);
  });

  it('wrong codes until none is accepted, and a code nobody asked for', async () => {
    const known = await visitor();
    const unknown = nobody();
    await send(known.email);
    await send(unknown);
    const first = await answer(enter(unknown, wrongFor(unknown)));
    expect(first.status).toBe(400);
    expect(await answer(enter(known.email, wrongFor(known.email)))).toEqual(first);
    expect(await answer(enter(nobody(), '000000'))).toEqual(first);
    let last = first;
    for (let i = 0; i < 4; i += 1) {
      last = await answer(enter(unknown, wrongFor(unknown)));
      expect(await answer(enter(known.email, wrongFor(known.email)))).toEqual(last);
    }
    // The tries of the code are used up: the right one is refused too, for both.
    const ended = await answer(enter(unknown, codes.get(unknown)));
    expect(ended.status).toBeGreaterThanOrEqual(400);
    expect(await answer(enter(known.email, codes.get(known.email)))).toEqual(ended);
  });
});

describe('a code belongs to one address', () => {
  it('the code made for A does not sign in B; it signs in A, once', async () => {
    const a = nobody();
    const b = (await visitor()).email;
    await send(a);
    do await send(b);
    while (codes.get(b) === codes.get(a));
    const code = codes.get(a);
    const foreign = await enter(b, code);
    expect(foreign.status).toBe(400);
    expect(foreign.headers.getSetCookie().join(';')).not.toMatch(/session_token=/);
    const own = await enter(a, code);
    expect(own.status).toBe(200);
    expect(own.headers.getSetCookie().join(';')).toMatch(/session_token=/);
    expect(((await own.json()) as { user: { email: string } }).user.email).toBe(a);
    const again = await enter(a, code);
    expect(again.status).toBe(400);
    expect(again.headers.getSetCookie().join(';')).not.toMatch(/session_token=/);
  });
});

describe('a signup is its own person’s only', () => {
  it('another person’s id, an unknown one and a malformed one: one "not found"', async () => {
    const owner = await visitor();
    const signupId = await startedBy(owner.session);
    const { session } = await visitor();
    const none = await call(session, 'signup.status', { signupId: newId() });
    expect(none.status).toBe(404);
    // The third has the length and the characters of an id.
    for (const id of [signupId, 'not-an-id', 'f'.repeat(36), '']) {
      expect(await call(session, 'signup.status', { signupId: id })).toEqual(none);
      expect(await call(session, 'signup.verify', { signupId: id, code: '123456' })).toEqual(none);
    }
    // It exists: its owner is answered.
    expect(await call(owner.session, 'signup.status', { signupId })).toMatchObject({
      status: 200,
      data: { status: 'started' },
    });
  });

  it('nobody signed in: "sign in first", whatever the id', async () => {
    const owner = await visitor();
    const signupId = await startedBy(owner.session);
    const said = await call(null, 'signup.status', { signupId: newId() });
    expect(said.status).toBe(401);
    for (const id of [signupId, 'not-an-id']) {
      expect(await call(null, 'signup.status', { signupId: id })).toEqual(said);
      expect(await call(null, 'signup.verify', { signupId: id, code: '123456' })).toEqual(said);
    }
  });
});
