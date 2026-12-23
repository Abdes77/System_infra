// Attack cases added by the independent review of the shelf of learned import profiles (TIMPL1S06;
// docs/design/part-40-changes.md L4 to L9): who gets past the gate, what a request written in
// another way leaves in the staff audit, an offer that changes while staff look at it, and seeded
// orders of every change, after each of which no text stands that nobody offers any more.
import { STAFF_PERMISSIONS } from '@erp/api-contract-admin';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { seedTenant, testApp } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { deleteTenant } from '../../src/procedures/delete.ts';
import {
  ADMIN_TEST_HOST,
  type AdminCallResult,
  type StaffTestSession,
  signInStaff,
  staffApp,
} from '../../src/testing.ts';
import {
  asClient,
  asMigrator,
  bodyWith,
  forget,
  letters,
  newSignature,
  OFFERS,
  offerRow,
  PROFILES,
  plantedWord,
  plantOffer,
  publishTestTemplate,
  rowsHolding,
  rowText,
  withdraw,
} from './support.ts';

const RUN = letters();
const NAME = `Known system ${RUN}`;
const tenantIds: string[] = [];
const roleKeys: string[] = [];
const staff = staffApp();
let owner: StaffTestSession;
let template: string;

beforeAll(async () => {
  [owner, template] = await Promise.all([signInStaff('owner'), publishTestTemplate()]);
});
afterAll(async () => {
  vi.restoreAllMocks();
  await forget(tenantIds, RUN);
  await asMigrator(
    `delete from staff.two_factor where user_id in
       (select id from staff."user" where role_key = any($1::text[]))`,
    [roleKeys],
  );
  await asMigrator('delete from staff."user" where role_key = any($1::text[])', [roleKeys]);
  await asMigrator('delete from staff.roles where key = any($1::text[])', [roleKeys]);
});

const call = (procedure: string, input: unknown, cookie = owner.cookie) =>
  staff.call(`staff.intakeProfiles.${procedure}`, input, cookie);
async function ok<T>(procedure: string, input: unknown, cookie?: string): Promise<T> {
  const res = await call(procedure, input, cookie);
  expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
}

async function workspace(): Promise<string> {
  const { tenantId } = await createTestTenant();
  tenantIds.push(tenantId);
  return tenantId;
}
/** An open offer of a workspace, and the publish of it that is right. */
async function offered(
  tenantId: string,
  { signature = newSignature(), word = plantedWord() } = {},
) {
  const body = bodyWith(word, signature, template);
  const id = await plantOffer({
    tenantId,
    offeredBy: newId(),
    signatures: [signature],
    body,
    unfamiliar: [word],
  });
  const publish = { offerId: id, name: NAME, confirmHeaders: [word] };
  return { id, tenantId, word, signature, body, publish };
}
type Offered = Awaited<ReturnType<typeof offered>>;

/** One input for each of the eight procedures, all of them right. */
const inputsFor = (offer: Offered, profileId: string): Record<string, unknown> => ({
  offers: {},
  offer: { offerId: offer.id },
  list: {},
  get: { profileId },
  publish: offer.publish,
  reject: { offerId: offer.id, reason: 'duplicate' },
  rename: { profileId, name: `${NAME} two` },
  retire: { profileId },
});

describe('who gets past the gate', () => {
  /** A staff role of this file, written as the role editor writes it, and somebody who has it. */
  async function signedInWith(permissions: readonly string[]): Promise<StaffTestSession> {
    const key = `imp-${letters()}`;
    roleKeys.push(key);
    await asMigrator(
      'insert into staff.roles (key, name, permissions) values ($1, $1, $2::text[])',
      [key, [...permissions]],
    );
    return signInStaff(key);
  }
  /** Each of the eight is refused with the status, tells nothing of the offer and changes nothing. */
  async function refusedOnEach(cookie: string, status: number) {
    const tenantId = await workspace();
    const [offer, behind] = [await offered(tenantId), await offered(tenantId)];
    const { profileId } = await ok<{ profileId: string }>('publish', behind.publish);
    const before = [await rowText(OFFERS, offer.id), await rowText(PROFILES, profileId)];
    for (const [procedure, input] of Object.entries(inputsFor(offer, profileId))) {
      const res = await call(procedure, input, cookie);
      expect(res.status, procedure).toBe(status);
      expect(JSON.stringify(res.data)).not.toContain(offer.word);
      expect(JSON.stringify(res.data)).not.toContain(behind.word);
    }
    expect([await rowText(OFFERS, offer.id), await rowText(PROFILES, profileId)]).toEqual(before);
  }

  it('case 24: a role with every permission but this one is refused on each of the eight', async () => {
    const every = STAFF_PERMISSIONS.filter((permission) => permission !== 'intake.profiles');
    const other = await signedInWith(every);
    await refusedOnEach(other.cookie, 403);
  });

  it('case 24: a role with this permission alone is let in here and nowhere else', async () => {
    const only = await signedInWith(['intake.profiles']);
    await ok('offers', {}, only.cookie);
    const elsewhere = await staff.call('tenants.list', {}, only.cookie);
    expect(elsewhere.status).toBe(403);
  });

  it('case 24: a staff user who is disabled loses the session that was open', async () => {
    const person = await signedInWith(['intake.profiles']);
    await ok('offers', {}, person.cookie);
    const answer = await staff.call(
      'staffUsers.setDisabled',
      { staffId: person.staffId, disabled: true },
      owner.cookie,
    );
    expect(answer.status, JSON.stringify(answer.data)).toBe(200);
    await refusedOnEach(person.cookie, 401);
  });

  it('case 24: nobody, and a support session in a workspace, are no staff session', async () => {
    await refusedOnEach('', 401);
    const email = `imp${letters()}@example.test`;
    const tenant = await seedTenant({
      subdomain: `imp${letters()}`,
      plan: 'standard',
      users: [email],
    });
    tenantIds.push(tenant.tenantId);
    const support = await signInStaff('support');
    const started = await staff.call(
      'support.start',
      { tenantId: tenant.tenantId, userId: tenant.users[email], reason: 'Review' },
      support.cookie,
    );
    expect(started.status, JSON.stringify(started.data)).toBe(200);
    const { pathname, search } = new URL((started.data as { url: string }).url);
    const client = testApp();
    const redeemed = await client.as(null, tenant.host).get(`${pathname}${search}`);
    const cookie = redeemed.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .join('; ');
    // The session is a good one, in the workspace.
    expect(await client.as({ cookie }, tenant.host).call('me.get')).toMatchObject({
      status: 200,
      data: { support: { staffId: support.staffId } },
    });
    await refusedOnEach(cookie, 401);
    // Nor does the workspace's own API know the procedures.
    const inside = await client
      .as({ cookie }, tenant.host)
      .call('staff.intakeProfiles.offers' as never, {} as never);
    expect((inside as { status: number }).status).toBe(404);
  });
});

describe('a request that is written in another way', () => {
  const URL_OF = (procedure: string) =>
    `https://${ADMIN_TEST_HOST}/api/rpc/staff/intakeProfiles/${procedure}`;
  async function send(procedure: string, init: RequestInit, query = ''): Promise<AdminCallResult> {
    const headers = new Headers(init.headers);
    headers.set('cookie', owner.cookie);
    headers.set('origin', `https://${ADMIN_TEST_HOST}`);
    const res = await staff.fetch(
      new Request(`${URL_OF(procedure)}${query}`, { ...init, headers }),
    );
    const text = await res.text();
    return { status: res.status, data: text };
  }
  const asJson = (body: unknown): RequestInit => ({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const asForm = (body: unknown): RequestInit => {
    const form = new FormData();
    form.set('data', JSON.stringify(body));
    form.set('maps', '[]');
    return { method: 'POST', body: form };
  };

  it('case 37: an unknown member the protocol calls undefined is refused, and leaves no audit row', async () => {
    const offer = await offered(await workspace());
    for (const type of [undefined, 0, 1, 2, 3, 4, 5, 6, 7]) {
      const body = {
        json: { ...offer.publish, note: offer.word },
        ...(type === undefined ? {} : { meta: [[type, 'note']] }),
      };
      for (const init of [asJson(body), asForm(body)]) {
        const res = await send('publish', init);
        expect(res.status, `meta ${type}: ${res.data}`).toBeGreaterThanOrEqual(400);
        expect(await offerRow(offer.id)).toMatchObject({ state: 'offered' });
      }
    }
    expect(await rowsHolding(offer.word)).toEqual([OFFERS]);
  });

  it('case 37: a form, a query and a changed type keep no header in the staff audit', async () => {
    const tenantId = await workspace();
    const input = (offer: Offered) => ({ json: offer.publish });
    const ways: ((offer: Offered) => Promise<AdminCallResult>)[] = [
      (offer) => send('publish', asForm(input(offer))),
      (offer) =>
        send('publish', { ...asJson(input(offer)), headers: { 'content-type': 'text/plain' } }),
      (offer) =>
        send(
          'publish',
          { method: 'GET' },
          `?data=${encodeURIComponent(JSON.stringify(input(offer)))}`,
        ),
      // Every header as a set, a map or a date of the protocol.
      (offer) => send('publish', asJson({ ...input(offer), meta: [[6, 'confirmHeaders']] })),
      (offer) => send('publish', asJson({ ...input(offer), meta: [[1, 'confirmHeaders', 0]] })),
    ];
    for (const [n, way] of ways.entries()) {
      const offer = await offered(tenantId);
      const res = await way(offer);
      const label = `way ${n}: ${res.status} ${res.data}`;
      const held = await rowsHolding(offer.word);
      expect(held, label).toEqual(res.status === 200 ? [OFFERS, PROFILES] : [OFFERS]);
    }
  });

  it('case 37: a name that a joining offer does not need is checked, for the audit would keep it', async () => {
    const tenantId = await workspace();
    const first = await offered(tenantId);
    const { profileId } = await ok<{ profileId: string }>('publish', first.publish);
    const joining = await offered(tenantId, { signature: first.signature });
    const address = `${letters()}@example.org`;
    const res = await call('publish', { ...joining.publish, name: address, profileId });
    expect(res).toMatchObject({
      status: 422,
      data: { data: { issues: [{ path: 'name', code: 'email' }] } },
    });
    expect(await rowsHolding(address)).toEqual([]);
    expect(await offerRow(joining.id)).toMatchObject({ state: 'offered' });
    await ok('publish', { ...joining.publish, name: '', profileId });
  });

  it('case 22: a refused publish is not logged, neither its input nor the text of the offer', async () => {
    const offer = await offered(await workspace());
    const said: unknown[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...args) => void said.push(...args)),
    );
    const extra = plantedWord();
    try {
      for (const input of [
        { ...offer.publish, confirmHeaders: [offer.word, extra] },
        { ...offer.publish, note: extra },
        { ...offer.publish, name: `${extra}@example.org` },
        { ...offer.publish, profileId: newId() },
      ]) {
        const res = await call('publish', input);
        expect(res.status).toBeGreaterThanOrEqual(400);
        expect(res.status).toBeLessThan(500);
      }
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    expect(said.map(String).join('\n')).not.toMatch(new RegExp(`${extra}|${offer.word}`));
    expect(await rowsHolding(extra)).toEqual([]);
  });

  it('case 22: a cursor holds a time and the id of an offer, nothing of its workspace', async () => {
    const tenantId = await workspace();
    const signature = newSignature();
    const ids = Array.from({ length: 51 }, () => newId());
    const by = newId();
    await asMigrator(
      `insert into ${OFFERS} (id, tenant_id, offered_by, state, signatures, reason)
       select id, $2::uuid, $3::uuid, 'rejected', $4::text[], 'duplicate' from unnest($1::uuid[]) as x (id)`,
      [ids, tenantId, by, [signature]],
    );
    let cursor: string | null = null;
    let seen = 0;
    do {
      const page: { nextCursor: string | null } = await ok('offers', {
        state: 'rejected',
        ...(cursor ? { cursor } : {}),
      });
      expect(JSON.stringify(page)).not.toContain(tenantId);
      expect(JSON.stringify(page)).not.toContain(by);
      cursor = page.nextCursor;
      if (cursor === null) break;
      seen++;
      const parts = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
      expect(parts).toEqual([
        expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/),
        expect.stringMatching(/^[0-9a-f-]{36}$/),
      ]);
      expect(parts).not.toContain(tenantId);
      expect(parts).not.toContain(by);
    } while (cursor);
    expect(seen).toBeGreaterThan(0);
  });
});

describe('an offer that is not what staff looked at', () => {
  it('case 20: a body the table takes and the format does not breaks no list and repeats nothing', async () => {
    const tenantId = await workspace();
    const word = plantedWord();
    const good = JSON.stringify(bodyWith(word, newSignature(), template));
    const nested = `${'['.repeat(3_000)}"${word}"${']'.repeat(3_000)}`;
    const bodies = [
      good.replace('{', `{"__proto__": {"secret": "${word}"}, `),
      good.replace('"id"', `"__proto__": "${word}", "id"`),
      good.replace('"kind"', `"constructor": "${word}", "kind"`),
      good.replace('"columnCount":3', '"columnCount":1e400'),
      good.replace('"columnCount":3', '"columnCount":-0.5'),
      `{"version": 1, "template": "__proto__", "tables": {"length": 1000000000}}`,
      `{"version": 1, "template": {"key": "${word}"}, "tables": null}`,
      `{"version": 1, "template": "${template}", "tables": ${nested}}`,
    ];
    for (const body of bodies) {
      const id = newId();
      await asMigrator(
        `insert into ${OFFERS} (id, tenant_id, offered_by, state, signatures, body)
         values ($1::uuid, $2::uuid, $3::uuid, 'offered', $4::text[], $5::text::jsonb)`,
        [id, tenantId, newId(), [newSignature()], body],
      );
      const shown = await ok('offer', { offerId: id });
      expect(shown, body.slice(0, 80)).toMatchObject({ readable: false, body: null });
      const res = await call('publish', { offerId: id, name: NAME, confirmHeaders: [] });
      expect(res.status, body.slice(0, 80)).toBe(422);
      expect(JSON.stringify([shown, res.data])).not.toMatch(new RegExp(`${word}|__proto__`));
    }
    const { rows } = await ok<{ rows: unknown[] }>('offers', {});
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain(word);
  });

  it('case 24: the text behind an id changed after staff saw it: the confirmation does not fit', async () => {
    const offer = await offered(await workspace());
    const shown = await ok<{ unfamiliar: string[] }>('offer', { offerId: offer.id });
    expect(shown.unfamiliar).toEqual([offer.word]);
    const other = plantedWord();
    await asMigrator(
      `update ${OFFERS} set body = $2::text::jsonb, unfamiliar = $3::text[] where id = $1::uuid`,
      [offer.id, JSON.stringify(bodyWith(other, offer.signature, template)), [other]],
    );
    const res = await call('publish', { ...offer.publish, confirmHeaders: shown.unfamiliar });
    expect(res).toMatchObject({
      status: 422,
      data: {
        data: {
          issues: [
            { path: 'confirmHeaders', code: 'header_not_confirmed' },
            { path: 'confirmHeaders', code: 'header_not_in_offer' },
          ],
        },
      },
    });
    expect(JSON.stringify(res.data)).not.toContain(other);
    expect(await rowsHolding(other)).toEqual([OFFERS]);
  });

  it('case 38: a header of the list that is not in its stored form is not shown and refuses', async () => {
    const word = plantedWord();
    for (const listed of [`${word}\u202egnp`, `<b>${word}</b>`, `=${word}`, `${word}\n${word}`]) {
      const offer = await offered(await workspace());
      await asMigrator(`update ${OFFERS} set unfamiliar = $2::text[] where id = $1::uuid`, [
        offer.id,
        [offer.word, listed],
      ]);
      const shown = await ok<{ unfamiliar: string[]; hidden: number }>('offer', {
        offerId: offer.id,
      });
      expect(shown, JSON.stringify(listed)).toMatchObject({ unfamiliar: [offer.word], hidden: 1 });
      expect(JSON.stringify(shown)).not.toContain(word);
      const res = await call('publish', { ...offer.publish, confirmHeaders: [offer.word, listed] });
      expect(res).toMatchObject({
        status: 422,
        data: { data: { issues: [{ path: 'unfamiliar.1', code: 'not_normalized' }] } },
      });
    }
  });

  it('case 38: a header with a letter nobody sees cannot be confirmed', async () => {
    // U+1160 is a letter to Unicode and draws nothing: staff would read a familiar word.
    const word = `name${'\u1160'.repeat(3)}`;
    const offer = await offered(await workspace(), { word });
    const shown = await ok<{ body: unknown; readable: boolean }>('offer', { offerId: offer.id });
    expect(shown).toMatchObject({ body: null, readable: false });
    expect((await call('publish', offer.publish)).status).toBe(422);
    expect(await offerRow(offer.id)).toMatchObject({ state: 'offered' });
  });
});

describe('every order of leaving', () => {
  /** The same numbers for the same seed (mulberry32). */
  function randomOf(seed: number): (below: number) => number {
    let a = seed;
    return (below) => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) % below;
    };
  }

  /**
   * Three workspaces, one signature, three texts, 60 changes two at a time. After each pair: a text
   * stands only while an offer holds it (or a workspace that offered it was deleted), a published
   * profile has an offer behind it (the same exception), and an offer is behind a profile that is
   * not withdrawn.
   */
  it.each([1, 2, 3, 4])(
    'leaving: seed %i, no text and no profile outlives its offers',
    async (seed) => {
      const random = randomOf(seed);
      const pick = <T>(list: readonly T[]): T => list[random(list.length)] as T;
      const signature = newSignature();
      const words = [plantedWord(), plantedWord(), plantedWord()];
      let tenants = [await workspace(), await workspace(), await workspace()];
      const offers: Offered[] = [];
      /** The texts a deleted workspace had offered: what was published of them may stay. */
      const orphaned = new Set<string>();
      const profiles = async () =>
        (await asMigrator(
          `select id::text as id, state, body::text as body from ${PROFILES} where signatures && $1::text[]`,
          [[signature]],
        )) as { id: string; state: string; body: string | null }[];

      const step = async (round: number): Promise<() => Promise<unknown>> => {
        const kind = random(12);
        // The newest ones: those that came first are soon withdrawn.
        const offer = offers.length ? pick(offers.slice(-5)) : undefined;
        const profile = pick([undefined, ...(await profiles()).map(({ id }) => id)]);
        if (!offer || kind < 3) {
          const tenantId = pick(tenants);
          const word = pick(words);
          return async () => void offers.push(await offered(tenantId, { signature, word }));
        }
        if (kind < 6) {
          const input = profile
            ? { ...offer.publish, profileId: profile, replace: random(2) === 0 }
            : offer.publish;
          return () => call('publish', input);
        }
        if (kind < 9) return () => withdraw(offer.tenantId, offer.id);
        if (kind === 9) return () => call('reject', { offerId: offer.id, reason: 'duplicate' });
        if (kind === 10 && profile) return () => call('retire', { profileId: profile });
        // Two workspaces go, late: what stood before had no exception.
        if (kind === 11 && round > 20 && tenants.length > 1) {
          const gone = pick(tenants);
          tenants = tenants.filter((id) => id !== gone);
          for (const { tenantId, word } of offers) if (tenantId === gone) orphaned.add(word);
          await asMigrator(`update platform.tenants set status = 'closed' where id = $1::uuid`, [
            gone,
          ]);
          return () => deleteTenant(gone);
        }
        return async () => undefined;
      };

      let done = 0;
      for (let round = 0; round < 30; round++) {
        const [one, two] = [await step(round), await step(round)];
        const answers = await Promise.all([one(), two()]);
        for (const answer of answers) {
          const status = (answer as AdminCallResult | undefined)?.status;
          if (status === 200) done++;
          if (status !== undefined) expect([200, 404, 409, 422]).toContain(status);
        }
        const standing = await asMigrator(
          `select body::text as body, state, profile_id::text as profile from ${OFFERS}
            where signatures && $1::text[] and body is not null`,
          [[signature]],
        );
        const now = await profiles();
        for (const word of words) {
          const isOffered = standing.some(({ body }) => String(body).includes(word));
          const isPublished = now.some(({ body }) => body?.includes(word));
          if (isPublished && !orphaned.has(word)) expect(isOffered, `round ${round}`).toBe(true);
          if (!isOffered && !isPublished) expect(await rowsHolding(word)).toEqual([]);
        }
        for (const { id, state } of now) {
          const behind = standing.filter((o) => o.state === 'published' && o.profile === id);
          if (state === 'published' && orphaned.size === 0) {
            expect(behind.length, `round ${round}`).toBeGreaterThan(0);
          }
          if (state === 'withdrawn') expect(behind, `round ${round}`).toEqual([]);
        }
        const answered = await asClient(
          'select id::text as id from platform_api.intake_profiles_by_signature($1::text[])',
          [[signature]],
        );
        expect(answered.map(({ id }) => id).sort()).toEqual(
          now.flatMap(({ id, state }) => (state === 'published' ? [id] : [])).sort(),
        );
      }
      // Enough of the staff's changes went through for the orders to mean something.
      expect(done).toBeGreaterThan(5);
    },
    60_000,
  );
});
