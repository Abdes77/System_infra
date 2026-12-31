// `staff.intakeProfiles.*` (track TIMPL1; docs/design/part-40-changes.md L4 to L9, section 7): what
// each procedure answers and writes, its pages, its conflicts and its audit row. The attack cases
// and the races are in `attack.test.ts`, the check of a publish is in `publish-check.test.ts`.
import type { DraftOp } from '@erp/config';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import type { LearnedBody } from '@erp/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { publishTemplateVersion, saveTemplateDraft } from '../../src/config/template-store.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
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
  plantProfile,
  profilesWith,
  publishTestTemplate,
  rowText,
  withdraw,
} from './support.ts';

const RUN = letters();
const NAME = `Known system ${RUN}`;
const staff = staffApp();
let owner: StaffTestSession;
let template: string;
let tenantId: string;

beforeAll(async () => {
  owner = await signInStaff('owner');
  template = await publishTestTemplate();
  ({ tenantId } = await createTestTenant());
});
afterAll(() => forget([tenantId], RUN));

const call = (procedure: string, input: unknown) =>
  staff.call(`staff.intakeProfiles.${procedure}`, input, owner.cookie);

async function ok<T = Record<string, unknown>>(procedure: string, input: unknown): Promise<T> {
  const res = await call(procedure, input);
  expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
}
async function refused(procedure: string, input: unknown, status: number, data: unknown) {
  const res = await call(procedure, input);
  expect(res, `${procedure}: ${JSON.stringify(res.data)}`).toMatchObject({ status, data });
}
const invalid = (procedure: string, input: unknown, path: string, code: string) =>
  refused(procedure, input, 422, { code: 'VALIDATION', data: { issues: [{ path, code }] } });
const conflict = (procedure: string, input: unknown, reason: string) =>
  refused(procedure, input, 409, { code: 'CONFLICT', data: { reason } });
const unknown = (procedure: string, input: unknown) =>
  refused(procedure, input, 404, { code: 'NOT_FOUND' });

interface Offer {
  id: string;
  word: string;
  signature: string;
  body: LearnedBody;
  publish: { offerId: string; name: string; confirmHeaders: string[] };
}
/** An open offer with one unfamiliar header, and the publish of it that is right. */
async function offered(
  change: { signature?: string; body?: unknown; unfamiliar?: string[] } = {},
): Promise<Offer> {
  const word = plantedWord();
  const signature = change.signature ?? newSignature();
  const body = bodyWith(word, signature, template);
  const id = await plantOffer({
    tenantId,
    offeredBy: newId(),
    signatures: [signature],
    body: change.body ?? body,
    unfamiliar: change.unfamiliar ?? [word],
  });
  return {
    id,
    word,
    signature,
    body,
    publish: { offerId: id, name: NAME, confirmHeaders: [word] },
  };
}
interface Published {
  profileId: string;
  version: number;
}
async function published(offer?: Offer): Promise<Offer & Published> {
  const one = offer ?? (await offered());
  return { ...one, ...(await ok<Published>('publish', one.publish)) };
}

interface Page {
  rows: { id: string; [member: string]: unknown }[];
  nextCursor: string | null;
}
/** Every page of a list; each but the last is full. */
async function pages(procedure: 'offers' | 'list', state?: string): Promise<Page['rows'][]> {
  const all: Page['rows'][] = [];
  let cursor: string | null = null;
  do {
    const page: Page = await ok<Page>(procedure, {
      ...(state ? { state } : {}),
      ...(cursor ? { cursor } : {}),
    });
    if (page.nextCursor) expect(page.rows).toHaveLength(50);
    all.push(page.rows);
    cursor = page.nextCursor;
  } while (cursor);
  return all;
}
const every = async (procedure: 'offers' | 'list', state?: string) =>
  (await pages(procedure, state)).flat();

const TIME = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);

describe('offers and offer', () => {
  it('an open offer, in the list and alone', async () => {
    const offer = await offered();
    const row = {
      id: offer.id,
      state: 'offered',
      offeredAt: TIME,
      reviewedAt: null,
      reason: null,
      profileId: null,
      template,
      tables: 1,
      unfamiliar: 1,
    };
    expect((await every('offers')).find(({ id }) => id === offer.id)).toEqual(row);
    expect(await ok('offer', { offerId: offer.id })).toEqual({
      ...row,
      body: offer.body,
      readable: true,
      unfamiliar: [offer.word],
      hidden: 0,
      profiles: [],
    });
  });

  it('the headers to confirm are the list of the offer joined with those of its body', async () => {
    const listed = plantedWord();
    const offer = await offered({ unfamiliar: [listed, listed] });
    const shown = await ok('offer', { offerId: offer.id });
    expect(shown).toMatchObject({ unfamiliar: [listed, offer.word].sort(), hidden: 0 });
    const row = (await every('offers')).find(({ id }) => id === offer.id);
    expect(row).toMatchObject({ unfamiliar: 2 });
  });

  it('a header of the list that looks like data is counted and not shown', async () => {
    const address = `${letters()}@example.org`;
    const offer = await offered();
    await asMigrator(`update ${OFFERS} set unfamiliar = $2::text[] where id = $1::uuid`, [
      offer.id,
      [address, offer.word, '070 123 45 67'],
    ]);
    const shown = await ok('offer', { offerId: offer.id });
    expect(shown).toMatchObject({ unfamiliar: [offer.word], hidden: 2 });
    expect(JSON.stringify(shown)).not.toContain(address);
    // The number, with its spaces, without them or a part of it. As a word of its own: the ids and
    // signatures beside it are random hex and hold `123` now and then.
    expect(JSON.stringify(shown)).not.toMatch(/\b123\b|0701234567/);
  });

  it('shows the published profiles that share a signature, and no other', async () => {
    const offer = await offered();
    const plant = (state: 'published' | 'retired', signatures: string[]) =>
      plantProfile({ name: NAME, signatures, body: offer.body, state });
    const shared = await plant('published', [newSignature(), offer.signature]);
    await plant('retired', [offer.signature]);
    await plant('published', [newSignature()]);
    expect((await ok('offer', { offerId: offer.id })).profiles).toEqual([
      { id: shared, name: NAME, version: 1, body: offer.body },
    ]);
  });

  it('unreadable: an offer that fails the format among good ones', async () => {
    const [before, word] = [await offered(), plantedWord()];
    const bad = await offered({ body: { version: 1, template: word, secret: word } });
    const after = await offered();
    const rows = await every('offers');
    const of = (id: string) => rows.find((row) => row.id === id);
    expect(of(bad.id)).toMatchObject({ state: 'offered', template: null, tables: null });
    for (const { id } of [before, after]) expect(of(id)).toMatchObject({ template, tables: 1 });
    expect(JSON.stringify(rows)).not.toContain(word);

    const shown = await ok('offer', { offerId: bad.id });
    expect(shown).toMatchObject({ readable: false, body: null, template: null, tables: null });
    expect(JSON.stringify(shown)).not.toContain(word);
    // Staff can still say no to it.
    await ok('reject', { offerId: bad.id, reason: 'looks_like_data' });
    expect(await ok('offer', { offerId: bad.id })).toMatchObject({
      state: 'rejected',
      readable: false,
      unfamiliar: [],
    });
  });

  it('pages of 50, oldest first, also when many came at one moment', async () => {
    const ids = Array.from({ length: 120 }, () => newId());
    // Two moments, each for half of the offers, the later one first.
    await asMigrator(
      `insert into ${OFFERS} (id, tenant_id, offered_by, offered_at, state, signatures, reason)
       select id, $2::uuid, id, now() - (n % 2) * interval '1 microsecond', 'rejected', $3::text[],
              'duplicate'
         from unnest($1::uuid[]) with ordinality as x (id, n)`,
      [ids, tenantId, [newSignature()]],
    );
    const found = await pages('offers', 'rejected');
    expect(found.length).toBeGreaterThan(2);
    const mine = found.flat().filter(({ id }) => ids.includes(id));
    const sorted = (rest: number) => ids.filter((_, i) => (i + 1) % 2 === rest).sort();
    expect(mine.map(({ id }) => id)).toEqual([...sorted(1), ...sorted(0)]);
    expect(mine[0]).toMatchObject({ state: 'rejected', reason: 'duplicate', unfamiliar: 0 });
  });

  it('a remembered withdrawal is no offer', async () => {
    const id = newId();
    await withdraw(tenantId, id);
    expect(await offerRow(id)).toMatchObject({ state: 'withdrawn' });
    expect((await every('offers', 'withdrawn')).map((row) => row.id)).not.toContain(id);
    await unknown('offer', { offerId: id });
    await unknown('publish', { offerId: id, name: NAME, confirmHeaders: [] });
    await unknown('reject', { offerId: id, reason: 'duplicate' });
  });
});

describe('ids and cursors', () => {
  it('an unknown id is NOT_FOUND, a malformed one VALIDATION', async () => {
    const good = await offered();
    const calls: [string, string, object][] = [
      ['offer', 'offerId', {}],
      ['publish', 'offerId', { name: NAME, confirmHeaders: [] }],
      ['publish', 'profileId', good.publish],
      ['reject', 'offerId', { reason: 'duplicate' }],
      ['get', 'profileId', {}],
      ['rename', 'profileId', { name: NAME }],
      ['retire', 'profileId', {}],
    ];
    for (const [procedure, member, rest] of calls) {
      await unknown(procedure, { ...rest, [member]: newId() });
      await invalid(procedure, { ...rest, [member]: 'no id' }, member, 'invalid_id');
    }
    expect(await offerRow(good.id)).toMatchObject({ state: 'offered' });
  });

  it('a cursor that no list wrote is refused', async () => {
    const cursor = (...parts: unknown[]) =>
      Buffer.from(JSON.stringify(parts), 'utf8').toString('base64url');
    const time = '2026-01-31T10:00:00.000000Z';
    for (const bad of [
      'x',
      '',
      cursor(),
      cursor(time),
      cursor(time, 'x'),
      cursor('2026-02-30T10:00:00.000000Z', newId()),
      cursor('0000-01-01T10:00:00.000000Z', newId()),
      cursor(1, newId()),
      cursor(time, newId(), 'x'),
    ]) {
      await invalid('offers', { cursor: bad }, 'cursor', 'invalid_cursor');
      await invalid('list', { cursor: bad }, 'cursor', 'invalid_cursor');
    }
    await ok('offers', { cursor: cursor(time, newId()) });
    await ok('list', { cursor: cursor(newId()) });
  });

  it('a state or a reason that is none is refused', async () => {
    const { id } = await offered();
    for (const [procedure, input] of [
      ['offers', { state: 'retired' }],
      ['list', { state: 'offered' }],
      ['reject', { offerId: id, reason: 'because' }],
    ] as const) {
      expect((await call(procedure, input)).status, procedure).toBe(400);
    }
  });
});

describe('publish', () => {
  it('makes a new profile with the text of the offer', async () => {
    const { id, profileId, version, signature, body } = await published();
    expect(version).toBe(1);
    const row = {
      id: profileId,
      name: NAME,
      version: 1,
      state: 'published',
      publishedAt: TIME,
      updatedAt: TIME,
      tables: 1,
    };
    expect(await ok('get', { profileId })).toEqual({ ...row, signatures: [signature], body });
    expect((await every('list')).find((one) => one.id === profileId)).toEqual(row);
    expect(await ok('offer', { offerId: id })).toMatchObject({
      state: 'published',
      profileId,
      reviewedAt: TIME,
      reason: null,
    });
    const [kept] = await asMigrator(
      `select p.published_by::text as published, o.reviewed_by::text as reviewed
         from ${PROFILES} p join ${OFFERS} o on o.profile_id = p.id where p.id = $1::uuid`,
      [profileId],
    );
    expect(kept).toEqual({ published: owner.staffId, reviewed: owner.staffId });
  });

  it('without replace an offer joins: it stands behind the profile, which stays as it is', async () => {
    const first = await published();
    const second = await offered({ signature: first.signature });
    const before = await rowText(PROFILES, first.profileId);
    const { profileId } = first;
    // The name is ignored, whatever it is.
    expect(await ok('publish', { ...second.publish, name: ' ', profileId })).toEqual({
      profileId,
      version: 1,
    });
    expect(await rowText(PROFILES, profileId)).toBe(before);
    expect(await offerRow(second.id)).toMatchObject({
      state: 'published',
      profile_id: profileId,
      body: second.body,
    });
  });

  it('with replace the profile gets the text, the signatures and the name', async () => {
    const first = await published();
    const [other, word] = [newSignature(), plantedWord()];
    const [table] = bodyWith(word, first.signature, template).tables;
    const body = {
      version: 1,
      template,
      tables: [table, { ...table, id: 't2', signature: other }],
    };
    const second = await offered({ signature: first.signature, body, unfamiliar: [] });
    await asMigrator(`update ${OFFERS} set signatures = $2::text[] where id = $1::uuid`, [
      second.id,
      [first.signature, other],
    ]);
    const { profileId } = first;
    const name = `${NAME} new`;
    const input = { offerId: second.id, name, confirmHeaders: [word], profileId, replace: true };
    expect(await ok('publish', input)).toEqual({ profileId, version: 2 });
    const now = await ok('get', { profileId });
    expect(now).toMatchObject({ name, version: 2, state: 'published', tables: 2, body });
    expect(now.signatures).toEqual([first.signature, other]);
    // The first one's text is no longer that of the profile; the offer stays published behind it.
    expect(await offerRow(first.id)).toMatchObject({
      state: 'published',
      profile_id: profileId,
      body: first.body,
    });
  });

  it('refuses a profile that does not fit, and leaves both as they were', async () => {
    const offer = await offered();
    const { profileId } = await published();
    const before = await rowText(PROFILES, profileId);
    for (const replace of [false, true]) {
      const input = { ...offer.publish, profileId, replace };
      await invalid('publish', input, 'profileId', 'no_shared_signature');
    }
    await invalid('publish', { ...offer.publish, replace: true }, 'replace', 'profile_required');
    expect(await rowText(PROFILES, profileId)).toBe(before);

    const plant = (state: 'retired' | 'withdrawn') =>
      plantProfile({
        name: NAME,
        signatures: [offer.signature],
        body: state === 'withdrawn' ? null : offer.body,
        state,
      });
    for (const id of [await plant('retired'), await plant('withdrawn')]) {
      const input = { ...offer.publish, profileId: id };
      await conflict('publish', input, 'profile_not_published');
    }
    expect(await offerRow(offer.id)).toMatchObject({ state: 'offered', profile_id: null });
  });

  it('an offer that is no longer open is a conflict', async () => {
    const done = await published();
    await conflict('publish', done.publish, 'offer_not_open');
    await conflict('reject', { offerId: done.id, reason: 'duplicate' }, 'offer_not_open');
    const rejected = await offered();
    await ok('reject', { offerId: rejected.id, reason: 'duplicate' });
    await conflict('publish', rejected.publish, 'offer_not_open');
    const gone = await offered();
    await withdraw(tenantId, gone.id);
    await conflict('publish', gone.publish, 'offer_not_open');
    await conflict('reject', { offerId: gone.id, reason: 'duplicate' }, 'offer_not_open');
  });

  it('asks the newest published version of the template, never a draft', async () => {
    const key = await publishTestTemplate();
    const [row] = await asMigrator('select id::text as id from platform.templates where key = $1', [
      key,
    ]);
    const templateId = String(row?.id);
    const [first] = await asMigrator(
      'select doc from platform.template_versions where template_id = $1::uuid and version = 1',
      [templateId],
    );
    const objects = (first?.doc as { objects: { id: string; key: string }[] } | undefined)?.objects;
    const idOf = (name: string) => objects?.find((object) => object.key === name)?.id as string;
    const actor = { userId: null, staffId: owner.staffId, requestId: 'intake-profiles-draft' };
    // The draft has a new field, whose label is a word of the file, and no badge.
    const word = plantedWord();
    const ops: DraftOp[] = [
      {
        op: 'add',
        object: {
          id: newId(),
          kind: 'field',
          key: 'extra',
          body: { typeId: idOf('visitor'), name: { en: word }, type: 'text', order: 30 },
        },
      },
      { op: 'remove', id: idOf('badge') },
    ];
    await withConn('admin', 'platform', (c) => saveTemplateDraft(c, actor, templateId, ops));

    const make = async (fieldKey: string) => {
      const signature = newSignature();
      const body = bodyWith(word, signature, key);
      const field = body.tables[0]?.fields[1];
      if (field) field.fieldKey = fieldKey;
      const offer = await offered({ signature, body, unfamiliar: [] });
      return { offerId: offer.id, name: NAME };
    };
    const [badge, badgeToo, extra] = [
      await make('badge'),
      await make('badge'),
      await make('extra'),
    ];
    const path = 'body.tables.0.fields.1.fieldKey';
    await invalid('publish', { ...extra, confirmHeaders: [word] }, path, 'unknown_field');
    expect(await ok('offer', { offerId: badge.offerId })).toMatchObject({ unfamiliar: [word] });
    await ok('publish', { ...badge, confirmHeaders: [word] });

    await withConn('admin', 'platform', (c) => publishTemplateVersion(c, actor, templateId));
    await invalid('publish', { ...badgeToo, confirmHeaders: [] }, path, 'unknown_field');
    // The word is a label now, so there is nothing to confirm.
    expect(await ok('offer', { offerId: extra.offerId })).toMatchObject({ unfamiliar: [] });
    await ok('publish', { ...extra, confirmHeaders: [] });
  });
});

describe('reject, list, rename and retire', () => {
  it('reject keeps the code and deletes the text', async () => {
    for (const reason of ['not_a_known_system', 'looks_like_data', 'duplicate', 'wrong_mapping']) {
      const offer = await offered();
      expect(await ok('reject', { offerId: offer.id, reason })).toEqual({});
      expect(await offerRow(offer.id)).toMatchObject({ body: null, unfamiliar: [] });
      expect(await ok('offer', { offerId: offer.id })).toMatchObject({
        state: 'rejected',
        reason,
        reviewedAt: TIME,
        profileId: null,
      });
    }
  });

  it('list gives pages of 50, of one state or of all', async () => {
    const ids = Array.from({ length: 60 }, () => newId());
    await asMigrator(
      `insert into ${PROFILES} (id, name, state, signatures)
       select id, $2, 'withdrawn', $3::text[] from unnest($1::uuid[]) as x (id)`,
      [ids, NAME, [newSignature()]],
    );
    const { profileId } = await published();
    for (const state of [undefined, 'withdrawn']) {
      const found = await pages('list', state);
      expect(found.length).toBeGreaterThan(1);
      const mine = found.flat().filter(({ id }) => ids.includes(id));
      expect(mine.map(({ id }) => id)).toEqual([...ids].sort());
      expect(mine[0]).toMatchObject({ state: 'withdrawn', tables: null });
      expect(found.flat().some(({ id }) => id === profileId)).toBe(state === undefined);
    }
    expect(await ok('get', { profileId: ids[0] })).toMatchObject({ body: null, tables: null });
  });

  it('a retired profile is answered to nobody and keeps its text until the withdrawal', async () => {
    const { id, profileId, signature, body } = await published();
    const answered = () =>
      asClient('select name from platform_api.intake_profiles_by_signature($1::text[])', [
        [signature],
      ]);
    expect(await answered()).toEqual([{ name: NAME }]);
    expect(await ok('retire', { profileId })).toEqual({ profileId });
    expect(await answered()).toEqual([]);
    expect(await profilesWith([signature])).toEqual([
      { id: profileId, state: 'retired', version: 1, body },
    ]);
    await conflict('retire', { profileId }, 'profile_not_published');
    await withdraw(tenantId, id);
    expect(await profilesWith([signature])).toMatchObject([{ state: 'withdrawn', body: null }]);
    await conflict('retire', { profileId }, 'profile_not_published');
  });

  it('rename trims, and works in every state, because the name is still read', async () => {
    const { id, profileId } = await published();
    const rename = async (name: string) => {
      expect(await ok('rename', { profileId, name: `  ${name} ` })).toEqual({ profileId, name });
      expect(await ok('get', { profileId })).toMatchObject({ name });
    };
    await rename(`${NAME} a`);
    await ok('retire', { profileId });
    await rename(`${NAME} b`);
    await withdraw(tenantId, id);
    await rename(`${NAME} c`);
  });
});

describe('the name of a profile goes to every workspace', () => {
  /** The name is refused by both, with the code, and neither the offer nor the profile changes. */
  async function refusedByBoth(names: [string, string][]) {
    const offer = await offered();
    const { profileId } = await published();
    const before = [await rowText(OFFERS, offer.id), await rowText(PROFILES, profileId)];
    for (const [name, code] of names) {
      await invalid('publish', { ...offer.publish, name }, 'name', code);
      await invalid('rename', { profileId, name }, 'name', code);
    }
    expect([await rowText(OFFERS, offer.id), await rowText(PROFILES, profileId)]).toEqual(before);
    expect(await profilesWith([offer.signature])).toEqual([]);
  }

  it('case 38: a line break or a sign nobody sees', () =>
    refusedByBoth(
      ['\n', '\r', '\u0000', '\t', '\u2028', '\u2029', '\u202e', '\u200b', '\ufeff', '\ud800'].map(
        (sign) => [`Known${sign}system ${RUN}`, 'invalid_character'],
      ),
    ));

  it('case 38: an e-mail address, a web address or a phone number', () =>
    refusedByBoth([
      ['jan@example.org', 'email'],
      [`System of jan@example.org`, 'email'],
      ['https://example.org/crm', 'url'],
      ['www.example.org', 'url'],
      ['+46 70 123 45 67', 'phone'],
    ]));

  it('case 38: letters and signs that draw nothing', () =>
    refusedByBoth(
      ['\u3164', '\u1160', '\u115f', '\uffa0', '\u2800', '\u034f', '\ufe0f'].flatMap((sign) => [
        [sign, 'invalid_character'],
        [`Known${sign}system ${RUN}`, 'invalid_character'],
      ]),
    ));

  it('case 38: a phone number beside other words', async () => {
    await refusedByBoth([
      ['Anna 070-123 45 67', 'phone'],
      ['System (tel:+46 70 123 45 67)', 'phone'],
      ['Known system 08-123 456 78 Stockholm', 'phone'],
    ]);
    // A year and a version are none.
    const { profileId } = await published();
    for (const name of [`${RUN} 97-2003`, `${RUN} 2019-2023`, `${RUN} 29.0.1 (2026)`]) {
      expect(await ok('rename', { profileId, name })).toEqual({ profileId, name });
    }
  });

  it('case 38: a phone number beside another number, or written with a long dash', async () => {
    await refusedByBoth([
      ['Known system 2024 +46 70 123 45 67', 'phone'],
      ['Known system 2024+46701234567', 'phone'],
      ['Known system 3 070-123 45 67', 'phone'],
      ['Anna 070-123 45 67 (2026)', 'phone'],
      ['Anna 070\u2013123 45 67', 'phone'],
    ]);
    // Several years and versions are none.
    const { profileId } = await published();
    for (const name of [`${RUN} 2.0 2019\u20132023 (2026)`, `${RUN} 365 2021 16.0.1`]) {
      expect(await ok('rename', { profileId, name })).toEqual({ profileId, name });
    }
  });

  it('case 38: blanks, nothing, and more than 80 signs', async () => {
    await refusedByBoth([
      ['', 'required'],
      ['   ', 'required'],
      [' \n\u00a0\u3000 ', 'required'],
      ['a'.repeat(81), 'too_long'],
    ]);
    // 80 are good, counted as the database counts them.
    const { profileId } = await published();
    const name = `${RUN}${'😀'.repeat(80 - RUN.length)}`;
    expect(await ok('rename', { profileId, name })).toEqual({ profileId, name });
  });

  it('case 38: with replace the name is checked too, for the profile gets it', async () => {
    const { profileId, signature } = await published();
    const offer = await offered({ signature });
    const input = { ...offer.publish, name: 'jan@example.org', profileId, replace: true };
    await invalid('publish', input, 'name', 'email');
    expect(await ok('get', { profileId })).toMatchObject({ name: NAME, version: 1 });
  });
});

describe('the staff audit', () => {
  it('one row for each change, with ids, the version, the state and codes; none for the rest', async () => {
    // Somebody who does nothing else, so every row of theirs is of this case.
    const own = await signInStaff('owner');
    const as = (procedure: string, input: unknown) =>
      staff.call(`staff.intakeProfiles.${procedure}`, input, own.cookie);
    const [offer, joining, rejected] = [await offered(), await offered(), await offered()];
    const name = NAME;

    const made = await as('publish', offer.publish);
    const { profileId } = made.data as Published;
    for (const [procedure, input, status] of [
      ['offers', {}, 200],
      ['offer', { offerId: offer.id }, 200],
      ['list', {}, 200],
      ['get', { profileId }, 200],
      ['publish', offer.publish, 409],
      ['publish', { ...joining.publish, confirmHeaders: [] }, 422],
      ['publish', { ...joining.publish, name: 'jan@example.org' }, 422],
      ['publish', { ...joining.publish, profileId }, 422],
      ['publish', { ...joining.publish, note: joining.word }, 400],
      ['reject', { offerId: offer.id, reason: 'duplicate' }, 409],
      ['reject', { offerId: newId(), reason: 'duplicate' }, 404],
      ['rename', { profileId, name: '' }, 422],
      ['retire', { profileId: newId() }, 404],
      ['reject', { offerId: rejected.id, reason: 'wrong_mapping' }, 200],
      ['rename', { profileId, name: `${name} two` }, 200],
      ['retire', { profileId }, 200],
      ['retire', { profileId }, 409],
    ] as const) {
      const res = await as(procedure, input);
      expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(status);
    }

    const rows = await asMigrator(
      `select action, target, detail - 'requestId' as detail from platform.staff_audit
        where staff_id = $1::uuid and action like 'staff.intakeProfiles.%' order by at, id`,
      [own.staffId],
    );
    const row = (action: string, target: string, detail: object) => ({
      action: `staff.intakeProfiles.${action}`,
      target,
      detail,
    });
    expect(rows).toEqual([
      row('publish', `intakeOffer:${offer.id}`, {
        input: { offerId: offer.id, name, confirmHeaders: '[redacted]' },
        profileId,
        version: 1,
      }),
      row('reject', `intakeOffer:${rejected.id}`, {
        input: { offerId: rejected.id, reason: 'wrong_mapping' },
        state: 'rejected',
        reason: 'wrong_mapping',
      }),
      row('rename', `intakeProfile:${profileId}`, {
        input: { profileId, name: `${name} two` },
        version: 1,
        state: 'published',
      }),
      row('retire', `intakeProfile:${profileId}`, {
        input: { profileId },
        version: 1,
        state: 'retired',
      }),
    ]);
  });
});
