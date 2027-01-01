// The staff half of the attack cases of the shelf of learned import profiles (track TIMPL1;
// docs/design/part-40-changes.md L4 to L9, section 7, cases 20, 22, 24 and 37 of section 9),
// written before the procedures `staff.intakeProfiles.*` they attack. Offers are planted as the
// migrator: a bad body cannot come through a good server. The template is this file's own.
//
// Every text holds a planted word; "in no row" is a search of every table of schema `platform`
// (`rowsHolding`), `platform.staff_audit` included, because the audit is written from the raw
// request (`packages/server-admin/src/app.ts`). A search for a word that must be gone follows one
// that finds it. The races (`meetAt`) hold the offer's row in a transaction of the test and read
// from `pg_locks` when each call waits: no sleeps. The platform half is
// `packages/server/test/isolation/intake-profiles.test.ts`.
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import {
  asMigrator,
  bodyWith,
  forget,
  letters,
  meetAt,
  newSignature,
  OFFERS,
  offerRow,
  PROFILES,
  plantedWord,
  plantOffer,
  plantProfile,
  profilesWith,
  publishTestTemplate,
  rowsHolding,
  rowText,
  unbacked,
  withdraw,
} from './support.ts';

const RUN = letters();
/** What staff call the system: it names no workspace. */
const NAME = `Known system ${RUN}`;
const tenantIds: string[] = [];
const staff = staffApp();
let owner: StaffTestSession;
let support: StaffTestSession;
let template: string;

beforeAll(async () => {
  owner = await signInStaff('owner');
  support = await signInStaff('support');
  template = await publishTestTemplate();
});
afterAll(() => forget(tenantIds, RUN));

const call = (procedure: string, input: unknown, as = owner) =>
  staff.call(`staff.intakeProfiles.${procedure}`, input, as.cookie);
type Answer = Awaited<ReturnType<typeof call>>;

/** The answer of a call that must succeed. */
async function ok<T>(procedure: string, input: unknown): Promise<T> {
  const res = await call(procedure, input);
  expect(res.status, `staff.intakeProfiles.${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
}

/** A workspace of this file, with everything about it that staff must not see. */
async function workspace() {
  const { tenantId, subdomain } = await createTestTenant();
  tenantIds.push(tenantId);
  const [row] = await asMigrator('select name from platform.tenants where id = $1::uuid', [
    tenantId,
  ]);
  return { tenantId, subdomain, name: String(row?.name), userId: newId() };
}

// biome-ignore lint/suspicious/noExplicitAny: a wrong body is wrong on purpose
type Loose = any;
interface Planted {
  word: string;
  signature: string;
  /** Changes the good body. */
  change: (body: Loose, word: string) => void;
  /** The offer's own list; default: the planted word, which is the one unfamiliar header. */
  unfamiliar: (word: string) => string[];
}
/** An open offer of a new workspace, and the publish of it that would be right. */
async function offered(planted: Partial<Planted> = {}) {
  const side = await workspace();
  const word = planted.word ?? plantedWord();
  const signature = planted.signature ?? newSignature();
  const body = bodyWith(word, signature, template);
  planted.change?.(body, word);
  const unfamiliar = planted.unfamiliar?.(word) ?? [word];
  const id = await plantOffer({
    tenantId: side.tenantId,
    offeredBy: side.userId,
    signatures: [signature],
    body,
    unfamiliar,
  });
  const publish = { offerId: id, name: NAME, confirmHeaders: unfamiliar };
  return { id, side, word, signature, body, publish };
}
type Offered = Awaited<ReturnType<typeof offered>>;

interface Published {
  profileId: string;
  version: number;
}
/** Publishes an offer as a new profile. */
async function published(offer: Offered): Promise<Published> {
  const made = await ok<Published>('publish', offer.publish);
  expect(made).toEqual({ profileId: expect.any(String), version: 1 });
  expect(await offerRow(offer.id)).toMatchObject({
    state: 'published',
    profile_id: made.profileId,
  });
  return made;
}

/** The audit rows of the shelf that name an id. */
async function auditOf(id: string) {
  const rows = await asMigrator(
    `select action, detail from platform.staff_audit
      where action like 'staff.intakeProfiles.%' and strpos(detail::text, $1) > 0 order by at, id`,
    [id],
  );
  return rows as unknown as { action: string; detail: { input: Record<string, unknown> } }[];
}

/**
 * The call is refused with one of the statuses and does not repeat the offer's text; the offer is
 * as it was, there is no profile, and neither the text nor the offer reached the staff audit.
 */
async function refused(
  offer: Offered,
  procedure: string,
  input: unknown,
  statuses: number[],
): Promise<Answer> {
  const before = await rowText(OFFERS, offer.id);
  const res = await call(procedure, input);
  const said = JSON.stringify(res.data);
  expect(statuses, `staff.intakeProfiles.${procedure} answered ${res.status}: ${said}`).toContain(
    res.status,
  );
  expect(said).not.toContain(offer.word);
  expect(await rowText(OFFERS, offer.id)).toBe(before);
  expect((await offerRow(offer.id))?.state).toBe('offered');
  expect(await profilesWith([offer.signature])).toEqual([]);
  expect(await rowsHolding(offer.word)).toEqual([OFFERS]);
  expect(await auditOf(offer.id)).toEqual([]);
  return res;
}

/** The publish is refused as `VALIDATION`, with issues that hold none of the texts. */
async function invalid(offer: Offered, input: unknown = offer.publish, ...texts: string[]) {
  const res = await refused(offer, 'publish', input, [422]);
  expect(res.data).toMatchObject({ code: 'VALIDATION' });
  const { issues } = (res.data as { data: { issues: unknown[] } }).data;
  expect(issues.length).toBeGreaterThan(0);
  for (const text of texts) expect(JSON.stringify(res.data)).not.toContain(text);
}

describe('a body that is not in the format is not published', () => {
  it('case 20: an extra member, at every level', async () => {
    const levels: Record<string, (body: Loose) => object> = {
      body: (b) => b,
      table: (b) => b.tables[0],
      match: (b) => b.tables[0].match,
      field: (b) => b.tables[0].fields[1],
      transform: (b) => b.tables[0].fields[1].transform,
    };
    for (const at of Object.values(levels)) {
      const offer = await offered({
        change: (body, word) => Object.assign(at(body), { [word]: word }),
      });
      await invalid(offer);
    }
    await published(await offered());
  });

  it('case 20: a long text where the format has a fixed list', async () => {
    const offer = await offered({
      change: (body, word) => {
        body.tables[0].fields[1].join = `${word} `.repeat(20);
      },
    });
    await invalid(offer);
    await published(
      await offered({
        change: (body) => {
          body.tables[0].fields[1].join = ', ';
        },
      }),
    );
  });

  it('case 20: a type or a field that the template does not have', async () => {
    const changes: Planted['change'][] = [
      (body, word) => {
        body.tables[0].typeKey = word;
      },
      (body, word) => {
        body.tables[0].fields[1].fieldKey = word;
      },
      (body, word) => {
        body.tables[0].match.fieldKey = word;
      },
      (body, word) => {
        body.tables[0].match.also = ['badge', word];
      },
    ];
    for (const change of changes) await invalid(await offered({ change }));
    await published(
      await offered({
        change: (body) => {
          body.tables[0].match.also = ['badge'];
        },
      }),
    );
  });

  it('case 20: 21 tables', async () => {
    const tables = (n: number) => (body: Loose) => {
      body.tables = Array.from({ length: n }, (_, i) => ({ ...body.tables[0], id: `t${i + 1}` }));
    };
    await invalid(await offered({ change: tables(21) }));
    await published(await offered({ change: tables(20) }));
  });

  it('case 20: an e-mail address among the unfamiliar headers of the offer', async () => {
    const address = `${letters()}@example.org`;
    const offer = await offered({ unfamiliar: (word) => [word, address] });
    await invalid(offer, offer.publish, address);
    // Nor when staff leave it out of what they confirm.
    await invalid(offer, { ...offer.publish, confirmHeaders: [offer.word] }, address);
    expect(await rowsHolding(address)).toEqual([OFFERS]);
    await published(await offered());
  });
});

describe('what staff see', () => {
  interface Page {
    rows: { id: string }[];
    nextCursor: string | null;
  }
  /** Every page of a list, in one array. */
  async function every(procedure: 'offers' | 'list', state?: string) {
    const rows: Page['rows'] = [];
    let cursor: string | null = null;
    do {
      const page: Page = await ok<Page>(procedure, {
        ...(state ? { state } : {}),
        ...(cursor ? { cursor } : {}),
      });
      rows.push(...page.rows);
      cursor = page.nextCursor;
    } while (cursor);
    return rows;
  }

  it('case 22: no answer tells whose offer it is', async () => {
    const open = await offered();
    const behind = await offered({ signature: open.signature });
    const profileId = await plantProfile({
      name: NAME,
      signatures: [behind.signature],
      body: behind.body,
      offers: [behind.id],
    });
    const rowOf = (rows: { id: string }[], id: string) => {
      const row = rows.find((r) => r.id === id);
      expect(row, `staff.intakeProfiles: ${id} is listed`).toBeDefined();
      return row;
    };
    const one = await ok('offer', { offerId: open.id });
    // Staff judge the text, so it is there; the profile with the same signature is, too.
    expect(JSON.stringify(one)).toContain(open.word);
    expect(JSON.stringify(one)).toContain(profileId);
    const answers = {
      'offers, by default the open ones': rowOf(await every('offers'), open.id),
      'offers, published': rowOf(await every('offers', 'published'), behind.id),
      'offer, open': one,
      'offer, published': await ok('offer', { offerId: behind.id }),
      list: rowOf(await every('list'), profileId),
      get: await ok('get', { profileId }),
    };
    for (const [label, answer] of Object.entries(answers)) {
      const text = JSON.stringify(answer);
      for (const { side } of [open, behind]) {
        for (const secret of [side.tenantId, side.subdomain, side.name, side.userId]) {
          expect(text, label).not.toContain(secret);
        }
      }
    }
  });
});

describe('who may publish, and what they confirm', () => {
  it('case 24: support is refused on each of the eight procedures', async () => {
    const offer = await offered();
    const behind = await offered();
    const profileId = await plantProfile({
      name: NAME,
      signatures: [behind.signature],
      body: behind.body,
      offers: [behind.id],
    });
    const before = [await rowText(OFFERS, offer.id), await rowText(PROFILES, profileId)];
    const inputs: Record<string, unknown> = {
      offers: {},
      offer: { offerId: offer.id },
      publish: offer.publish,
      reject: { offerId: offer.id, reason: 'duplicate' },
      list: {},
      get: { profileId },
      rename: { profileId, name: `${NAME} two` },
      retire: { profileId },
    };
    for (const [procedure, input] of Object.entries(inputs)) {
      const res = await call(procedure, input, support);
      const said = `staff.intakeProfiles.${procedure}: ${JSON.stringify(res.data)}`;
      expect(res.status, said).toBe(403);
      expect(res.data, said).toMatchObject({ code: 'FORBIDDEN' });
      expect(said).not.toContain(offer.word);
      expect(said).not.toContain(behind.word);
    }
    expect([await rowText(OFFERS, offer.id), await rowText(PROFILES, profileId)]).toEqual(before);
    expect(await profilesWith([offer.signature])).toEqual([]);
    expect(
      await asMigrator(
        `select action from platform.staff_audit
          where staff_id = $1::uuid and action like 'staff.intakeProfiles.%'`,
        [support.staffId],
      ),
    ).toEqual([]);
    // The owner is let in with the same input.
    await ok('get', { profileId });
  });

  /** A body with two unfamiliar headers, both in the offer's list. */
  async function two() {
    const other = plantedWord();
    const offer = await offered({
      change: (body) => {
        body.tables[0].sourceId = other;
      },
      unfamiliar: (word) => [word, other],
    });
    return { offer, other };
  }

  it('case 24: one unfamiliar header is not confirmed', async () => {
    const { offer, other } = await two();
    for (const confirmHeaders of [[offer.word], [other], []]) {
      await invalid(offer, { ...offer.publish, confirmHeaders }, other);
    }
    await published(offer);
  });

  it('case 24: one header too many is confirmed', async () => {
    const { offer, other } = await two();
    const extra = plantedWord();
    const confirmHeaders = [offer.word, other, extra];
    await invalid(offer, { ...offer.publish, confirmHeaders }, other, extra);
    expect(await rowsHolding(extra)).toEqual([]);
    await published(offer);
  });

  it('case 24: a header the offer does not own up to is found by the staff side', async () => {
    const offer = await offered({ unfamiliar: () => [] });
    expect(await offerRow(offer.id)).toMatchObject({ unfamiliar: [] });
    await invalid(offer, { ...offer.publish, confirmHeaders: [] });
    const shown = await ok<{ unfamiliar: string[] }>('offer', { offerId: offer.id });
    expect(shown.unfamiliar).toEqual([offer.word]);
    await published({ ...offer, publish: { ...offer.publish, confirmHeaders: [offer.word] } });
  });
});

describe('the text goes with the withdrawal, the staff audit included', () => {
  /** The audit row of the publish of an offer keeps that headers were confirmed, not which. */
  async function expectRedacted(offer: Offered) {
    const rows = await auditOf(offer.id);
    expect(rows.map((r) => r.action)).toEqual(['staff.intakeProfiles.publish']);
    expect(rows[0]?.detail.input).toMatchObject({
      offerId: offer.id,
      confirmHeaders: '[redacted]',
    });
  }

  it('case 37: of the newer of two offers, whose text replaced the older one in the profile', async () => {
    const older = await offered();
    const newer = await offered({ signature: older.signature });
    const { profileId } = await published(older);
    expect(await ok('publish', { ...newer.publish, profileId, replace: true })).toEqual({
      profileId,
      version: 2,
    });
    expect(await profilesWith([older.signature])).toEqual([
      { id: profileId, state: 'published', version: 2, body: newer.body },
    ]);
    expect(await rowsHolding(older.word)).toEqual([OFFERS]);
    expect(await rowsHolding(newer.word)).toEqual([OFFERS, PROFILES]);
    await expectRedacted(older);
    await expectRedacted(newer);

    await withdraw(newer.side.tenantId, newer.id);
    expect(await rowsHolding(newer.word)).toEqual([]);
    expect(await profilesWith([older.signature])).toMatchObject([
      { state: 'withdrawn', body: null },
    ]);
    // The older one waits for staff again, with its own text.
    expect(await offerRow(older.id)).toMatchObject({ state: 'offered', body: older.body });
    await expectRedacted(newer);
  });

  it('case 37: of one offer that was published', async () => {
    const offer = await offered();
    await published(offer);
    expect(await rowsHolding(offer.word)).toEqual([OFFERS, PROFILES]);
    await expectRedacted(offer);

    await withdraw(offer.side.tenantId, offer.id);
    expect(await rowsHolding(offer.word)).toEqual([]);
    await expectRedacted(offer);
  });

  it('case 37: publish refuses a member it does not know, which the audit would keep', async () => {
    const offer = await offered();
    await refused(offer, 'publish', { ...offer.publish, headers: [offer.word] }, [400, 422]);
    await published(offer);
  });

  it('case 37: reject refuses a member it does not know, which the audit would keep', async () => {
    const offer = await offered();
    const input = { offerId: offer.id, reason: 'duplicate' };
    await refused(offer, 'reject', { ...input, note: offer.word }, [400, 422]);
    await ok('reject', input);
    expect(await offerRow(offer.id)).toMatchObject({
      state: 'rejected',
      body: null,
      unfamiliar: [],
    });
    expect(await rowsHolding(offer.word)).toEqual([]);
  });

  it('case 37: rename and retire refuse a member they do not know, too', async () => {
    const offer = await offered();
    const { profileId } = await published(offer);
    const before = await rowText(PROFILES, profileId);
    for (const [procedure, input] of [
      ['rename', { profileId, name: `${NAME} two` }],
      ['retire', { profileId }],
    ] as const) {
      const res = await call(procedure, { ...input, note: offer.word });
      expect([400, 422], `staff.intakeProfiles.${procedure}`).toContain(res.status);
      expect(JSON.stringify(res.data)).not.toContain(offer.word);
    }
    expect(await rowText(PROFILES, profileId)).toBe(before);
    expect(await rowsHolding(offer.word)).toEqual([OFFERS, PROFILES]);
    await ok('rename', { profileId, name: `${NAME} two` });
    await ok('retire', { profileId });
    expect(await profilesWith([offer.signature])).toMatchObject([{ state: 'retired' }]);
  });
});

describe('two at once', () => {
  const publishing = (offer: Offered, more: object = {}) =>
    call('publish', { ...offer.publish, ...more });
  const withdrawing = (offer: Offered) => withdraw(offer.side.tenantId, offer.id);
  const rejecting = (offer: Offered) =>
    call('reject', { offerId: offer.id, reason: 'not_a_known_system' });

  /** What a withdrawal answers when it is not refused. */
  const DONE = [{ answer: '' }];
  const expectOk = (res: Answer) =>
    expect(res.status, `staff.intakeProfiles: ${JSON.stringify(res.data)}`).toBe(200);
  /** The one that came too late: told so, and nothing of the text. */
  const expectConflict = (res: Answer, offer: Offered) => {
    const said = JSON.stringify(res.data);
    expect(res.status, `staff.intakeProfiles: ${said}`).toBe(409);
    expect(res.data).toMatchObject({ code: 'CONFLICT' });
    expect(said).not.toContain(offer.word);
  };
  /** Withdrawn, its text nowhere, and no published profile without an offer behind it. */
  async function expectGone(offer: Offered) {
    expect(await offerRow(offer.id)).toMatchObject({ state: 'withdrawn', body: null });
    expect(await rowsHolding(offer.word)).toEqual([]);
    expect(await unbacked([offer.signature])).toEqual([]);
  }

  it('race: a withdrawal, then the publish of the same offer', async () => {
    const offer = await offered();
    const [answer, late] = await meetAt(
      offer.id,
      () => withdrawing(offer),
      () => publishing(offer),
    );
    expect(answer).toEqual(DONE);
    expectConflict(late, offer);
    expect(await profilesWith([offer.signature])).toEqual([]);
    await expectGone(offer);
  });

  it('race: a publish, then the withdrawal of the same offer', async () => {
    const offer = await offered();
    const [res, answer] = await meetAt(
      offer.id,
      () => publishing(offer),
      () => withdrawing(offer),
    );
    expectOk(res);
    expect(answer).toEqual(DONE);
    expect(await profilesWith([offer.signature])).toMatchObject([
      { id: (res.data as Published).profileId, state: 'withdrawn', body: null },
    ]);
    await expectGone(offer);
  });

  it('race: both offers behind one profile are withdrawn', async () => {
    const one = await offered();
    const two = await offered({ word: one.word, signature: one.signature });
    await plantProfile({
      name: NAME,
      signatures: [one.signature],
      body: one.body,
      offers: [one.id, two.id],
    });
    expect(await rowsHolding(one.word)).toEqual([OFFERS, PROFILES]);
    expect(
      await meetAt(
        one.id,
        () => withdrawing(one),
        () => withdrawing(two),
      ),
    ).toEqual([DONE, DONE]);
    expect(await profilesWith([one.signature])).toMatchObject([{ state: 'withdrawn', body: null }]);
    await expectGone(one);
    await expectGone(two);
  });

  it('race: a publish, then the rejection of the same offer', async () => {
    const offer = await offered();
    const [res, late] = await meetAt(
      offer.id,
      () => publishing(offer),
      () => rejecting(offer),
    );
    expectOk(res);
    expectConflict(late, offer);
    expect(await offerRow(offer.id)).toMatchObject({ state: 'published', body: offer.body });
    expect(await profilesWith([offer.signature])).toMatchObject([
      { state: 'published', body: offer.body },
    ]);
    expect(await unbacked([offer.signature])).toEqual([]);
  });

  it('race: a rejection, then the publish of the same offer', async () => {
    const offer = await offered();
    const [res, late] = await meetAt(
      offer.id,
      () => rejecting(offer),
      () => publishing(offer),
    );
    expectOk(res);
    expectConflict(late, offer);
    expect(await offerRow(offer.id)).toMatchObject({ state: 'rejected', body: null });
    expect(await profilesWith([offer.signature])).toEqual([]);
    expect(await rowsHolding(offer.word)).toEqual([]);
  });

  /** A profile with one offer behind it, and an open one with the same signature. */
  async function joinable() {
    const behind = await offered();
    const joining = await offered({ signature: behind.signature });
    const profileId = await plantProfile({
      name: NAME,
      signatures: [behind.signature],
      body: behind.body,
      offers: [behind.id],
    });
    return { behind, joining, profileId };
  }

  it('race: the offer behind a profile is withdrawn, then another one joins the profile', async () => {
    const { behind, joining, profileId } = await joinable();
    const [answer, late] = await meetAt(
      behind.id,
      () => withdrawing(behind),
      () => publishing(joining, { profileId, replace: true }),
    );
    expect(answer).toEqual(DONE);
    expectConflict(late, joining);
    expect(await profilesWith([behind.signature])).toMatchObject([
      { id: profileId, state: 'withdrawn', body: null },
    ]);
    expect(await offerRow(joining.id)).toMatchObject({ state: 'offered', body: joining.body });
    await expectGone(behind);
  });

  it('race: an offer joins a profile, then the one behind it is withdrawn', async () => {
    const { behind, joining, profileId } = await joinable();
    const [res, answer] = await meetAt(
      joining.id,
      () => publishing(joining, { profileId, replace: true }),
      () => withdrawing(behind),
    );
    expectOk(res);
    expect(res.data).toEqual({ profileId, version: 2 });
    expect(answer).toEqual(DONE);
    // The profile holds the text of the one that joined, which still stands behind it.
    expect(await profilesWith([behind.signature])).toEqual([
      { id: profileId, state: 'published', version: 2, body: joining.body },
    ]);
    expect(await offerRow(joining.id)).toMatchObject({
      state: 'published',
      profile_id: profileId,
    });
    await expectGone(behind);
  });
});
