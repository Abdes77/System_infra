// The tax registrations of a legal entity (docs/design/part-15.md R1; Q15.32): what the shipped
// packs `se` and `us` allow and refuse, the days a registration is valid on, what a change leaves
// in the audit (never a VAT number), and changes made at the same time.
import { OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { SaleTaxInput } from '@erp/tax';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  createRegistration,
  listRegistrations,
  type RegistrationInput,
  type RegistrationPatch,
  registrationsOn,
  removeRegistration,
  type TaxRegistration,
  updateRegistration,
} from '../../src/finance/registrations.ts';
import { setEntityArchived } from '../../src/money/entities.ts';
import { applyPack, usePackAppliersForTests } from '../../src/packs/index.ts';
import {
  actor,
  applied,
  entity,
  type Fixture,
  financeAudit,
  fresh,
  holdings,
  inOrder,
  issue,
  purgeTenants,
  putBack,
  refusalOf,
  sql,
  stale,
  taxEvents,
  useXaWith,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const DAY = '2026-12-23';
const SE_NUMBER = 'SE556036079301';
const DE_NUMBER = 'DE123456788';
const exists = { conflict: 'registration_exists' };

afterEach(putBack);
afterAll(purgeTenants);

const sweden = async (f: Fixture) => applied(f, 'SE', { baseCurrency: 'SEK' });
const states = async (f: Fixture) => applied(f, 'US', { baseCurrency: 'USD' });

const vat = (legalEntityId: string, over: Partial<RegistrationInput> = {}): RegistrationInput => ({
  legalEntityId,
  country: 'SE',
  scheme: 'vat',
  vatNumber: SE_NUMBER,
  validFrom: '2026-01-01',
  ...over,
});
const permit = (
  legalEntityId: string,
  over: Partial<RegistrationInput> = {},
): RegistrationInput => ({
  legalEntityId,
  country: 'US',
  region: 'CA',
  scheme: 'us_sales_tax',
  vatNumber: '101-234567',
  validFrom: '2026-01-01',
  ...over,
});
/** A sent value the types do not allow. */
const junk = <T>(value: unknown): T => value as T;
const keys = (rows: readonly { country: string; region: string | null; scheme: string }[]) =>
  rows.map((r) => [r.country, r.region, r.scheme].join('/'));

describe('createRegistration with the shipped packs', () => {
  it('SE: a VAT number in its normal form, and OSS for DE without a number', async () => {
    const f = await fresh();
    const id = await sweden(f);
    const own = await createRegistration(
      f.ctx,
      // An id in upper case is the same entity.
      vat(id.toUpperCase(), { vatNumber: ' se 556036-0793.01 ' }),
    );
    expect(own).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      legalEntityId: id,
      country: 'SE',
      region: null,
      scheme: 'vat',
      vatNumber: SE_NUMBER,
      validFrom: '2026-01-01',
      validTo: null,
      version: 1,
      createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
      updatedAt: own.createdAt,
    });
    const oss = await createRegistration(f.ctx, {
      legalEntityId: id,
      country: 'DE',
      scheme: 'oss',
      validFrom: '2026-07-01',
      validTo: '2026-07-01',
    });
    expect(oss).toMatchObject({ vatNumber: '', validFrom: '2026-07-01', validTo: '2026-07-01' });
    const numbered = await createRegistration(f.ctx, {
      legalEntityId: id,
      country: 'GR',
      region: null,
      scheme: 'oss',
      vatNumber: 'EL 123456789',
      validFrom: '2026-07-01',
    });
    expect(numbered.vatNumber).toBe('EL123456789');
    // A blank number is no number under OSS.
    expect(
      await createRegistration(f.ctx, vat(id, { scheme: 'oss', vatNumber: '  ' })),
    ).toMatchObject({ vatNumber: '' });
    expect(keys(await listRegistrations(f.db, id))).toEqual([
      'DE//oss',
      'GR//oss',
      'SE//oss',
      'SE//vat',
    ]);
  });

  it('US: a permit of California, the number free text of at most 40 characters', async () => {
    const f = await fresh();
    const id = await states(f);
    const ca = await createRegistration(f.ctx, permit(id, { vatNumber: '  SR Y AA 101-234567 ' }));
    expect(ca).toMatchObject({
      country: 'US',
      region: 'CA',
      scheme: 'us_sales_tax',
      vatNumber: 'SR Y AA 101-234567',
    });
    const long = '€'.repeat(40);
    expect(
      await createRegistration(f.ctx, permit(id, { region: 'TX', vatNumber: long })),
    ).toMatchObject({ vatNumber: long });
    const none = permit(id, { region: 'AL' });
    delete none.vatNumber;
    expect(await createRegistration(f.ctx, none)).toMatchObject({ vatNumber: '' });
    expect(keys(await listRegistrations(f.db, id))).toEqual([
      'US/AL/us_sales_tax',
      'US/CA/us_sales_tax',
      'US/TX/us_sales_tax',
    ]);
  });

  it('SE: every refusal by its path, nothing written', async () => {
    const f = await fresh();
    const id = await sweden(f);
    const before = await holdings(f);
    const cases: [Partial<RegistrationInput>, unknown][] = [
      [{ scheme: 'us_sales_tax', region: 'CA' }, issue('scheme', 'scheme_not_in_pack')],
      [{ scheme: junk('gst') }, issue('scheme', 'scheme_not_in_pack')],
      [{ region: 'CA' }, issue('region', 'unknown_region')],
      [{ region: '' }, issue('region', 'unknown_region')],
      [{ scheme: 'oss', region: 'CA' }, issue('region', 'unknown_region')],
      [{ country: 'NO', scheme: 'oss' }, issue('country', 'unknown_country')],
      // Northern Ireland has a VAT prefix and is no member state.
      [{ country: 'XI', scheme: 'oss', vatNumber: '' }, issue('country', 'unknown_country')],
      [{ country: 'NO' }, issue('vatNumber', 'unknown_country')],
      [{ country: 'se' }, issue('vatNumber', 'unknown_country')],
      [{ country: junk(undefined) }, issue('vatNumber', 'unknown_country')],
      [{ vatNumber: '' }, issue('vatNumber', 'invalid_format')],
      [{ vatNumber: undefined }, issue('vatNumber', 'invalid_format')],
      [{ vatNumber: DE_NUMBER }, issue('vatNumber', 'invalid_format')],
      [{ vatNumber: junk(null) }, issue('vatNumber', 'invalid_format')],
      [{ country: 'DE', scheme: 'oss', vatNumber: '12' }, issue('vatNumber', 'invalid_format')],
      [{ validFrom: '2026-02-30' }, issue('validFrom', 'invalid_day')],
      [{ validFrom: '0000-01-01' }, issue('validFrom', 'invalid_day')],
      [{ validFrom: junk(undefined) }, issue('validFrom', 'invalid_day')],
      [{ validTo: '2026-1-1' }, issue('validTo', 'invalid_day')],
      [{ validTo: '' }, issue('validTo', 'invalid_day')],
      [{ validTo: '2025-12-31' }, issue('validTo', 'invalid_range')],
      [
        { region: 'CA', vatNumber: 'x', validFrom: 'today' },
        [
          { path: 'region', code: 'unknown_region' },
          { path: 'vatNumber', code: 'invalid_format' },
          { path: 'validFrom', code: 'invalid_day' },
        ],
      ],
    ];
    for (const [over, refused] of cases) {
      expect(
        await refusalOf(() => createRegistration(f.ctx, vat(id, over))),
        JSON.stringify(over),
      ).toEqual(refused);
    }
    expect(await holdings(f)).toEqual(before);
  });

  it('US: every refusal by its path, nothing written', async () => {
    const f = await fresh();
    const id = await states(f);
    const before = await holdings(f);
    const cases: [Partial<RegistrationInput>, unknown][] = [
      [{ scheme: 'vat', region: null }, issue('scheme', 'scheme_not_in_pack')],
      [{ scheme: 'oss', region: null }, issue('scheme', 'scheme_not_in_pack')],
      [{ country: 'CA' }, issue('country', 'unknown_country')],
      [{ country: 'us' }, issue('country', 'unknown_country')],
      [{ region: undefined }, issue('region', 'region_required')],
      [{ region: null }, issue('region', 'region_required')],
      [{ region: '' }, issue('region', 'region_required')],
      // Delaware is a state of the pack and has no sales tax.
      [{ region: 'DE' }, issue('region', 'unknown_region')],
      [{ region: 'ZZ' }, issue('region', 'unknown_region')],
      [{ region: 'ca' }, issue('region', 'unknown_region')],
      [{ vatNumber: 'x'.repeat(41) }, issue('vatNumber', 'too_long')],
      [{ vatNumber: 'a\u0000b' }, issue('vatNumber', 'invalid_value')],
      [{ vatNumber: '\ud800' }, issue('vatNumber', 'invalid_value')],
      [{ vatNumber: junk(7) }, issue('vatNumber', 'invalid_value')],
      [{ validFrom: '2026-13-01' }, issue('validFrom', 'invalid_day')],
      [{ validTo: '2027-02-29' }, issue('validTo', 'invalid_day')],
      [{ validTo: '2025-12-31' }, issue('validTo', 'invalid_range')],
    ];
    for (const [over, refused] of cases) {
      expect(
        await refusalOf(() => createRegistration(f.ctx, permit(id, over))),
        JSON.stringify(over),
      ).toEqual(refused);
    }
    expect(await holdings(f)).toEqual(before);
  });

  it('a second row of one country, region and scheme is refused; another entity has its own', async () => {
    const f = await fresh();
    const id = await sweden(f);
    const us = await states(f);
    await createRegistration(f.ctx, vat(id));
    await createRegistration(f.ctx, permit(us));
    const before = await holdings(f);
    for (const again of [vat(id, { validFrom: '2030-01-01' }), permit(us, { vatNumber: '' })]) {
      expect(await refusalOf(() => createRegistration(f.ctx, again))).toEqual(exists);
    }
    expect(await holdings(f)).toEqual(before);
    // Another scheme, another region and another entity are other keys.
    await createRegistration(f.ctx, vat(id, { scheme: 'oss' }));
    await createRegistration(f.ctx, permit(us, { region: 'TX' }));
    await createRegistration(f.ctx, vat(await sweden(f)));
  });
});

describe('the days', () => {
  it('registrationsOn takes validFrom and validTo both in, and an open end', async () => {
    const f = await fresh();
    const id = await sweden(f);
    await createRegistration(f.ctx, vat(id, { validFrom: '2026-03-01', validTo: '2026-03-31' }));
    await createRegistration(f.ctx, {
      legalEntityId: id,
      country: 'DE',
      scheme: 'oss',
      validFrom: '2026-03-31',
    });
    const on = async (day: string) => keys(await registrationsOn(f.db, id, day));
    expect(await on('2026-02-28')).toEqual([]);
    expect(await on('2026-03-01')).toEqual(['SE//vat']);
    expect(await on('2026-03-30')).toEqual(['SE//vat']);
    expect(await on('2026-03-31')).toEqual(['DE//oss', 'SE//vat']);
    expect(await on('2026-04-01')).toEqual(['DE//oss']);
    expect(await on('9999-12-31')).toEqual(['DE//oss']);
    // The shape `determineSaleTax` takes, and nothing more: no number.
    const rows: SaleTaxInput['seller']['registrations'] = await registrationsOn(
      f.db,
      id,
      '2026-03-01',
    );
    expect(rows).toEqual([{ country: 'SE', region: null, scheme: 'vat' }]);
    // The list is every row, whatever the day.
    expect(await listRegistrations(f.db, id)).toHaveLength(2);
  });

  it('a malformed day is refused', async () => {
    const f = await fresh();
    const id = await sweden(f);
    for (const day of ['2026-02-30', '2026-1-1', '', 'today', '0000-01-01', junk<string>(null)]) {
      expect(await refusalOf(() => registrationsOn(f.db, id, day)), day).toEqual(
        issue('day', 'invalid_day'),
      );
    }
  });
});

describe('updateRegistration and removeRegistration', () => {
  it('create, update and remove: the audit member by member, the event, and no VAT number', async () => {
    const f = await fresh();
    const id = await sweden(f);
    const row = await createRegistration(f.ctx, vat(id, { validTo: '2026-12-31' }));
    const next = 'SE556703748501';
    const changed = await updateRegistration(f.ctx, {
      id: row.id.toUpperCase(),
      expectedVersion: 1,
      patch: { vatNumber: 'se 556703-7485 01', validFrom: '2026-02-01', validTo: null },
    });
    expect(changed).toEqual({
      ...row,
      vatNumber: next,
      validFrom: '2026-02-01',
      validTo: null,
      version: 2,
      updatedAt: changed.updatedAt,
    });
    expect(await listRegistrations(f.db, id)).toEqual([changed]);
    // Only the number, then only one day.
    await updateRegistration(f.ctx, {
      id: row.id,
      expectedVersion: 2,
      patch: { vatNumber: SE_NUMBER },
    });
    await updateRegistration(f.ctx, {
      id: row.id,
      expectedVersion: 3,
      patch: { validTo: '2027-06-30' },
    });
    await removeRegistration(f.ctx, { id: row.id });
    expect(await listRegistrations(f.db, id)).toEqual([]);

    const identity = { legalEntityId: id, country: 'SE', region: null, scheme: 'vat' };
    const audit = (action: string, detail: object) => ({
      action: `finance.tax.registration.${action}`,
      object_kind: 'tax_registration',
      actor: actor.userId,
      detail,
    });
    expect(await financeAudit(f, row.id)).toEqual([
      audit('create', { ...identity, validFrom: '2026-01-01', validTo: '2026-12-31' }),
      audit('update', {
        ...identity,
        validFrom: ['2026-01-01', '2026-02-01'],
        validTo: ['2026-12-31', null],
        vatNumberChanged: true,
      }),
      audit('update', { ...identity, vatNumberChanged: true }),
      audit('update', { ...identity, validTo: [null, '2027-06-30'] }),
      audit('remove', {
        ...identity,
        validFrom: '2026-02-01',
        validTo: '2027-06-30',
        version: 4,
      }),
    ]);
    const event = { kind: 'registration', id: row.id };
    expect(await taxEvents(f, row.id)).toEqual([event, event, event, event, event]);
    const texts = await sql<{ text: string }>(
      f.t,
      `select detail::text as text from tenant.audit_log
        union all select payload::text from ${OUTBOX_SOURCE} o`,
    );
    expect(texts.length).toBeGreaterThan(5);
    for (const number of ['556036', '556703']) {
      expect(texts.filter((t) => t.text.includes(number))).toEqual([]);
    }
  });

  it('a patch that changes nothing writes nothing, after the version was judged', async () => {
    const f = await fresh();
    const id = await states(f);
    const row = await createRegistration(f.ctx, permit(id));
    const before = await holdings(f);
    const same: RegistrationPatch[] = [
      {},
      { vatNumber: ' 101-234567 ', validFrom: '2026-01-01', validTo: null },
    ];
    for (const patch of same) {
      expect(await updateRegistration(f.ctx, { id: row.id, expectedVersion: 1, patch })).toEqual(
        row,
      );
      expect(
        await refusalOf(() => updateRegistration(f.ctx, { id: row.id, expectedVersion: 2, patch })),
      ).toEqual(stale);
    }
    expect(await holdings(f)).toEqual(before);
  });

  it('judges the merged row, in SE and US, and writes nothing on a refusal', async () => {
    const f = await fresh();
    const se = await sweden(f);
    const own = await createRegistration(f.ctx, vat(se, { validTo: '2026-06-30' }));
    const oss = await createRegistration(f.ctx, vat(se, { scheme: 'oss' }));
    const ca = await createRegistration(f.ctx, permit(await states(f), { validTo: '2026-06-30' }));
    const before = await holdings(f);
    const cases: [TaxRegistration, RegistrationPatch, unknown][] = [
      [own, { validFrom: '2026-07-01' }, issue('validTo', 'invalid_range')],
      [own, { validTo: '2025-12-31' }, issue('validTo', 'invalid_range')],
      [own, { validFrom: '2026-04-31' }, issue('validFrom', 'invalid_day')],
      [own, { validFrom: junk(null) }, issue('validFrom', 'invalid_day')],
      [own, { validTo: 'soon' }, issue('validTo', 'invalid_day')],
      [own, { vatNumber: '' }, issue('vatNumber', 'invalid_format')],
      [own, { vatNumber: DE_NUMBER }, issue('vatNumber', 'invalid_format')],
      [oss, { vatNumber: '1' }, issue('vatNumber', 'invalid_format')],
      [ca, { validFrom: '2026-07-01' }, issue('validTo', 'invalid_range')],
      [ca, { vatNumber: 'x'.repeat(41) }, issue('vatNumber', 'too_long')],
    ];
    for (const [row, patch, refused] of cases) {
      expect(
        await refusalOf(() => updateRegistration(f.ctx, { id: row.id, expectedVersion: 1, patch })),
        JSON.stringify(patch),
      ).toEqual(refused);
    }
    expect(await holdings(f)).toEqual(before);
    // Under OSS the number can be taken away again.
    await updateRegistration(f.ctx, {
      id: oss.id,
      expectedVersion: 1,
      patch: { vatNumber: '' },
    });
  });

  it('an unknown, malformed or other tenant id is the same NOT_FOUND, and the other is unchanged', async () => {
    const [f, other] = [await fresh(), await fresh()];
    const foreignEntity = await sweden(other);
    const foreign = await createRegistration(other.ctx, vat(foreignEntity));
    const before = [await holdings(f), await holdings(other)];
    for (const id of [newId(), 'x', junk<string>(null), foreign.id, foreign.id.toUpperCase()]) {
      const patch = { validTo: '2027-01-01' };
      expect(
        await refusalOf(() => updateRegistration(f.ctx, { id, expectedVersion: 1, patch })),
      ).toBe('NOT_FOUND');
      expect(await refusalOf(() => removeRegistration(f.ctx, { id }))).toBe('NOT_FOUND');
    }
    for (const id of [newId(), 'x', foreignEntity]) {
      for (const call of [
        () => listRegistrations(f.db, id),
        () => registrationsOn(f.db, id, DAY),
        () => createRegistration(f.ctx, vat(id)),
      ]) {
        expect(await refusalOf(call)).toBe('NOT_FOUND');
      }
    }
    expect([await holdings(f), await holdings(other)]).toEqual(before);
  });

  it('a registration whose scheme the pack dropped can be ended, and no other made', async () => {
    const f = await fresh();
    useXaWith('2026-01-01.1');
    const id = await applied(f, 'XA');
    const german = vat(id, { country: 'DE', vatNumber: DE_NUMBER });
    const row = await createRegistration(f.ctx, german);
    useXaWith('2026-01-01.2', [], (pack) => {
      if (pack.tax) pack.tax.registrationSchemes = ['oss'];
    });
    expect(await refusalOf(() => createRegistration(f.ctx, { ...german, country: 'SE' }))).toEqual(
      issue('scheme', 'scheme_not_in_pack'),
    );
    const patch = { validTo: '2026-06-30' };
    expect(
      await updateRegistration(f.ctx, { id: row.id, expectedVersion: 1, patch }),
    ).toMatchObject({ ...patch, vatNumber: DE_NUMBER, version: 2 });
  });

  it('a removed registration is gone, and its key free again', async () => {
    const f = await fresh();
    const id = await sweden(f);
    const row = await createRegistration(f.ctx, vat(id));
    await removeRegistration(f.ctx, { id: row.id });
    expect(await refusalOf(() => removeRegistration(f.ctx, { id: row.id }))).toBe('NOT_FOUND');
    expect(await createRegistration(f.ctx, vat(id))).toMatchObject({ version: 1 });
  });

  it('an update renews updatedAt and keeps createdAt', async () => {
    const f = await fresh();
    const row = await createRegistration(f.ctx, vat(await sweden(f)));
    const old = '2026-01-02T03:04:05.000Z';
    await sql(
      f.t,
      `update tenant.tax_registrations set created_at = $2::timestamptz, updated_at = $2::timestamptz
        where id = $1::uuid`,
      [row.id, old],
      true,
    );
    const patch = { validTo: '2027-01-01' };
    const after = await updateRegistration(f.ctx, { id: row.id, expectedVersion: 1, patch });
    expect(after.createdAt).toBe(old);
    expect(after.updatedAt > old).toBe(true);
  });
});

describe('the gate', () => {
  const calls = (f: Fixture, id: string): [string, () => Promise<unknown>][] => [
    ['listRegistrations', () => listRegistrations(f.db, id)],
    ['registrationsOn', () => registrationsOn(f.db, id, DAY)],
    ['createRegistration', () => createRegistration(f.ctx, vat(id, { country: 'DE' }))],
  ];

  it('no country, no pack and a pack not applied are refused, nothing written', async () => {
    const f = await fresh();
    const cases = [
      [await entity(f, null), 'entity_country_missing'],
      [await entity(f, 'FR'), 'no_country_pack'],
      [await entity(f, 'SE'), 'pack_not_applied'],
    ] as const;
    const before = await holdings(f);
    for (const [id, code] of cases) {
      for (const [name, call] of calls(f, id)) {
        expect(await refusalOf(call), name).toEqual(issue('legalEntityId', code));
      }
    }
    expect(await holdings(f)).toEqual(before);
  });

  it('update asks for the applied pack, remove does not', async () => {
    const f = await fresh();
    const id = await entity(f, 'SE');
    await applyPack(f.ctx, { legalEntityId: id });
    const row = await createRegistration(f.ctx, vat(id));
    // A pack applied before the part `tax`: the gate refuses until the next apply.
    await sql(
      f.t,
      `update tenant.country_pack_entities set parts = parts - 'tax'
        where legal_entity_id = $1::uuid`,
      [id],
      true,
    );
    const before = await holdings(f);
    const patch = { validTo: '2027-01-01' };
    expect(
      await refusalOf(() => updateRegistration(f.ctx, { id: row.id, expectedVersion: 1, patch })),
    ).toEqual(issue('legalEntityId', 'pack_not_applied'));
    expect(await holdings(f)).toEqual(before);
    usePackAppliersForTests(null);
    await removeRegistration(f.ctx, { id: row.id });
    expect((await financeAudit(f, row.id)).at(-1)?.action).toBe('finance.tax.registration.remove');
  });

  it('an archived entity is answered, and every change of it refused', async () => {
    const f = await fresh();
    const id = await sweden(f);
    const row = await createRegistration(f.ctx, vat(id));
    await setEntityArchived(f.ctx, { id, archived: true });
    expect(await listRegistrations(f.db, id)).toEqual([row]);
    expect(keys(await registrationsOn(f.db, id, DAY))).toEqual(['SE//vat']);
    const before = await holdings(f);
    const patch = { validTo: '2027-01-01' };
    for (const call of [
      () => createRegistration(f.ctx, vat(id, { scheme: 'oss' })),
      () => updateRegistration(f.ctx, { id: row.id, expectedVersion: 1, patch }),
      () => removeRegistration(f.ctx, { id: row.id }),
    ]) {
      expect(await refusalOf(call)).toEqual(issue('legalEntityId', 'archived'));
    }
    expect(await holdings(f)).toEqual(before);
  });
});

describe('changes at once', () => {
  it('two equal creates: one row, one registration_exists', async () => {
    const f = await fresh();
    for (let round = 1; round <= 4; round++) {
      const id = await sweden(f);
      const ended = await Promise.allSettled([1, 2].map(() => createRegistration(f.ctx, vat(id))));
      const won = ended.flatMap((e) => (e.status === 'fulfilled' ? [e.value] : []));
      const lost = ended.flatMap((e) => (e.status === 'rejected' ? [e.reason] : []));
      expect(lost).toMatchObject([{ code: 'CONFLICT', reason: 'registration_exists' }]);
      expect(await listRegistrations(f.db, id)).toEqual(won);
      expect(await financeAudit(f, won[0]?.id ?? '')).toHaveLength(1);
    }
  });

  it('a row only the unique index notices is registration_exists too', async () => {
    const f = await fresh();
    const id = await sweden(f);
    let ended: Promise<unknown> = Promise.resolve('not started');
    // Another writer's row, not yet committed: the check of the create does not see it, its
    // insert waits for that transaction and is then refused by the index.
    await inTenant(
      'admin',
      f.t.target,
      f.t.tenantId,
      async (c) => {
        await c.query(
          `insert into tenant.tax_registrations
             (tenant_id, id, legal_entity_id, country, scheme, vat_number, valid_from)
           values ($1::uuid, $2::uuid, $3::uuid, 'SE', 'vat', '', '2026-01-01')`,
          [f.t.tenantId, newId(), id],
        );
        ended = refusalOf(() => createRegistration(f.ctx, vat(id)));
        const until = Date.now() + 5000;
        for (;;) {
          const [row] = await c.query<{ n: number }>(
            `select count(*)::int as n from pg_locks
              where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))`,
          );
          if (row?.n) return;
          if (Date.now() > until) throw new Error('the create never waited for the row');
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
      },
      true,
    );
    expect(await ended).toEqual(exists);
    expect(await listRegistrations(f.db, id)).toHaveLength(1);
  });

  it('two updates with one expectedVersion: one wins, one is stale', async () => {
    const f = await fresh();
    const id = await sweden(f);
    const row = await createRegistration(f.ctx, vat(id));
    for (let round = 1; round <= 6; round++) {
      const ended = await Promise.allSettled(
        ['06', '09'].map((month) =>
          updateRegistration(f.ctx, {
            id: row.id,
            expectedVersion: round,
            patch: { validTo: `${2026 + round}-${month}-30` },
          }),
        ),
      );
      const won = ended.flatMap((e) => (e.status === 'fulfilled' ? [e.value] : []));
      const lost = ended.flatMap((e) => (e.status === 'rejected' ? [e.reason] : []));
      expect(lost).toMatchObject([{ code: 'CONFLICT', reason: 'stale_version' }]);
      expect(await listRegistrations(f.db, id)).toEqual(won);
      expect(won[0]?.version).toBe(round + 1);
    }
    expect(await financeAudit(f, row.id)).toHaveLength(7);
  });

  it('a create against setArchived: either order, and nothing is written after the archive', async () => {
    const f = await fresh();
    const create = (id: string) => () => createRegistration(f.ctx, vat(id));
    const archive = (id: string) => () => setEntityArchived(f.ctx, { id, archived: true });

    const first = await sweden(f);
    expect(await inOrder(f, [create(first), archive(first)])).toMatchObject([
      { status: 'fulfilled', value: { version: 1 } },
      { status: 'fulfilled' },
    ]);
    const second = await sweden(f);
    expect(await inOrder(f, [archive(second), create(second)])).toMatchObject([
      { status: 'fulfilled' },
      { status: 'rejected', reason: { issues: issue('legalEntityId', 'archived') } },
    ]);
    expect(await listRegistrations(f.db, second)).toEqual([]);
  });

  it('a removal before an update of the same row: the update finds nothing', async () => {
    const f = await fresh();
    const id = await sweden(f);
    const row = await createRegistration(f.ctx, vat(id));
    const patch = { validTo: '2027-01-01' };
    expect(
      await inOrder(f, [
        () => removeRegistration(f.ctx, { id: row.id }),
        () => updateRegistration(f.ctx, { id: row.id, expectedVersion: 1, patch }),
      ]),
    ).toMatchObject([
      { status: 'fulfilled' },
      { status: 'rejected', reason: { code: 'NOT_FOUND' } },
    ]);
    expect(await financeAudit(f, row.id)).toHaveLength(2);
  });

  it('an update before a removal of the same row: the audit of the removal holds the updated days', async () => {
    const f = await fresh();
    const id = await sweden(f);
    const row = await createRegistration(f.ctx, vat(id));
    const patch = { validFrom: '2026-02-01', validTo: '2027-01-01' };
    expect(
      await inOrder(f, [
        () => updateRegistration(f.ctx, { id: row.id, expectedVersion: 1, patch }),
        () => removeRegistration(f.ctx, { id: row.id }),
      ]),
    ).toMatchObject([{ status: 'fulfilled' }, { status: 'fulfilled' }]);
    expect((await financeAudit(f, row.id)).at(-1)).toMatchObject({
      action: 'finance.tax.registration.remove',
      detail: patch,
    });
  });

  it('an update and a removal that wait behind an archive of the entity are refused', async () => {
    const f = await fresh();
    const id = await sweden(f);
    const row = await createRegistration(f.ctx, vat(id));
    const refused = { status: 'rejected', reason: { issues: issue('legalEntityId', 'archived') } };
    const patch = { validTo: '2027-01-01' };
    expect(
      await inOrder(f, [
        () => setEntityArchived(f.ctx, { id, archived: true }),
        () => updateRegistration(f.ctx, { id: row.id, expectedVersion: 1, patch }),
        () => removeRegistration(f.ctx, { id: row.id }),
      ]),
    ).toMatchObject([{ status: 'fulfilled' }, refused, refused]);
    expect(await listRegistrations(f.db, id)).toEqual([row]);
  });
});
