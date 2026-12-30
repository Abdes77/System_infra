// The tax engine for a legal entity (step T15IS05b, Q15.74, design part 15 D13): what
// `taxContextFor` hands an engine from the pack, the settings and the registrations of an entity,
// and when `buyerVatValid` trusts a stored check, asks VIES or gives up. Packs are applied by
// `applyPack` with the real applier list. Stored evidence is what `checkVatNumber` stored for an
// answer of that age, and the adapter counts its calls.
import { type CountryPack, createRegistry, packFor, taxCodesOn } from '@erp/country-packs';
import { FIXTURE_PACKS } from '@erp/country-packs/testing';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import type { ViesAdapter, ViesAnswer, ViesQuery } from '../../src/adapters/vies.ts';
import { createRegistration } from '../../src/finance/registrations.ts';
import { setSettings, taxCodesAt } from '../../src/finance/tax.ts';
import { checkVatNumber, VAT_CHECKS_LIMIT_KEY } from '../../src/finance/vat.ts';
import {
  type BuyerVatQuestion,
  buyerVatValid,
  taxContextFor,
} from '../../src/invoicing/tax-context.ts';
import { type TaxDoc, type TaxDocLine, taxEngineFor } from '../../src/invoicing/tax-engine.ts';
import { setEntityArchived } from '../../src/money/entities.ts';
import { usePackRegistryForTests } from '../../src/packs/index.ts';
import {
  applied,
  entity,
  type Fixture,
  fresh,
  holdings,
  issue,
  purgeTenants,
  putBack,
  refusalOf,
  sql,
} from '../finance/support.ts';
import { useXa } from '../packs/support.ts';

const DAY = '2026-06-15';
const SELLER = 'SE556677889901';
const OTHER_SELLER = 'SE556016068001';
const BUYER = 'DE123456788';

function packOf(country: string): CountryPack {
  const answer = packFor(country);
  if (!answer.ok) throw new Error(answer.reason);
  return answer.pack;
}
const SE = packOf('SE');

const useFixturePacks = () =>
  usePackRegistryForTests(createRegistry([FIXTURE_PACKS.xa, FIXTURE_PACKS.xu]));
const sweden = (f: Fixture, vatNumber = SELLER) => applied(f, 'SE', { vatNumber });

afterEach(putBack);
afterAll(purgeTenants);

const line = (lineId: string, taxCode: string | null = null): TaxDocLine => ({
  lineId,
  taxCode,
  quantity: 1,
  unitPrice: 10_000,
  discountPercent: null,
  supply: 'goods',
  servicePlace: 'supplier',
  taxClass: null,
});
const consumer = (country: string): TaxDoc['buyer'] => ({
  country,
  region: null,
  postalCode: null,
  vatNumber: null,
  vatValid: null,
});

/** What the lines cost a consumer in `country` on `day`, by the entity's own context and engine. */
async function sold(
  f: Fixture,
  legalEntityId: string,
  day: string,
  country: string,
  lines = [line('a')],
) {
  const {
    entity: seller,
    pack,
    context,
    registrations,
  } = await taxContextFor(f.db, legalEntityId, day);
  const doc: TaxDoc = {
    taxPoint: day,
    seller: { country: seller.country ?? '', registrations },
    buyer: consumer(country),
    lines,
  };
  const answer = await taxEngineFor(pack).compute(context, doc, { quote: false });
  if (!answer.ok) return answer;
  return answer.lines.map(({ taxCode, rate, reason }) => `${taxCode} ${rate} ${reason}`);
}

describe('the context of an entity', () => {
  it('has the sales codes of the applied pack on the day, its lookup, default and registrations', async () => {
    const f = await fresh();
    const id = await sweden(f);
    const { entity: seller, pack, context, registrations } = await taxContextFor(f.db, id, DAY);
    expect(seller).toMatchObject({ id, country: 'SE', vatNumber: SELLER });
    expect(pack).toEqual(SE);
    expect(context.pack).toBe(pack);
    expect(context.day).toBe(DAY);
    expect(context.codes).toEqual(taxCodesOn(SE, DAY, 'sales'));
    // The pack has codes for purchases only, and none of them is here.
    expect(taxCodesOn(SE, DAY).length).toBeGreaterThan(context.codes.length);
    expect(context.find('SE', { category: 'K' })).toMatchObject({ code: 'K' });
    expect(context.defaultCode).toBe('S25');
    expect(registrations).toEqual([]);
    expect(await sold(f, id, DAY, 'SE')).toEqual(['S25 25 domestic']);
  });

  it('a registration counts on its days only: a German consumer pays German VAT under it', async () => {
    const f = await fresh();
    const id = await sweden(f);
    const oss = (country: string, validFrom: string, validTo: string | null) =>
      createRegistration(f.ctx, { legalEntityId: id, country, scheme: 'oss', validFrom, validTo });
    await oss('DE', '2026-01-01', '2026-05-31');
    await oss('SE', '2026-07-01', null);
    const swedish = ['S25 25 domestic'];
    const german = await sold(f, id, '2026-07-01', 'DE');
    expect(german).toEqual([expect.stringMatching(/ 19 oss$/)]);
    expect(await sold(f, id, '2026-05-31', 'DE')).toEqual(german);
    expect(await sold(f, id, '2026-06-01', 'DE')).toEqual(swedish);
    expect(await sold(f, id, '2026-06-30', 'DE')).toEqual(swedish);
    expect(await sold(f, id, '2025-12-31', 'DE')).toEqual(swedish);
    expect((await taxContextFor(f.db, id, '2026-07-01')).registrations).toEqual([
      { country: 'SE', region: null, scheme: 'oss' },
    ]);
  });

  it('a new rate of another member state holds from its day, and the context names the day', async () => {
    const f = await fresh();
    const id = await sweden(f);
    const from = { country: 'SE', scheme: 'oss' as const, validFrom: '2024-01-01' };
    await createRegistration(f.ctx, { legalEntityId: id, ...from });
    expect(await sold(f, id, '2024-08-31', 'FI')).toEqual(['OSS_FI_STD 24 oss']);
    expect(await sold(f, id, '2024-09-01', 'FI')).toEqual(['OSS_FI_STD 25.5 oss']);
    expect((await taxContextFor(f.db, id, '2024-08-31')).context.day).toBe('2024-08-31');
  });

  it('a code no longer offered still calculates, and a chosen default is used', async () => {
    const f = await fresh();
    const id = await sweden(f);
    await setSettings(f.ctx, {
      legalEntityId: id,
      expectedVersion: 1,
      offeredCodes: ['S25', 'S6'],
      defaultSalesCode: 'S6',
    });
    expect((await taxCodesAt(f.db, id, DAY)).map((c) => c.code)).toEqual(['S25', 'S6']);
    const { context } = await taxContextFor(f.db, id, DAY);
    expect(context.codes).toEqual(taxCodesOn(SE, DAY, 'sales'));
    expect(context.defaultCode).toBe('S6');
    expect(await sold(f, id, DAY, 'SE', [line('a', 'S12'), line('b')])).toEqual([
      'S12 12 domestic',
      'S6 6 domestic',
    ]);
  });

  it('passes every refusal of requirePack on, an entity in FR without a pack too', async () => {
    const f = await fresh();
    const of = (id: string, day = DAY) => refusalOf(() => taxContextFor(f.db, id, day));
    const at = (code: string) => issue('legalEntityId', code);
    expect(await of(await entity(f, null))).toEqual(at('entity_country_missing'));
    expect(await of(await entity(f, 'FR'))).toEqual(at('no_country_pack'));
    expect(await of(await entity(f, 'SE'))).toEqual(at('pack_not_applied'));
    const id = await sweden(f);
    expect(await of(id, '2026-02-30')).toEqual(issue('day', 'invalid_day'));

    const xa = await entity(f, 'XA');
    useXa((pack) => {
      delete pack.invoice;
    });
    expect(await of(xa)).toEqual(at('not_in_pack'));

    const other = await fresh();
    for (const unknown of [crypto.randomUUID(), 'no id', '']) {
      expect(await of(unknown), unknown).toBe('NOT_FOUND');
    }
    putBack();
    expect(await refusalOf(() => taxContextFor(other.db, id, DAY))).toBe('NOT_FOUND');
  });

  it('answers for an entity whose pack names no engine there is; the engine is refused', async () => {
    useFixturePacks();
    const f = await fresh();
    const { pack, context } = await taxContextFor(f.db, await applied(f, 'XU'), DAY);
    expect(context.defaultCode).toBe('US_ST');
    expect(await refusalOf(async () => taxEngineFor(pack))).toEqual(
      issue('legalEntityId', 'tax_engine_missing'),
    );
  });

  it('a new rate of the pack holds from its day with nothing written in the tenant', async () => {
    useFixturePacks();
    const f = await fresh();
    const id = await applied(f, 'XA');
    const before = await holdings(f);
    expect(await sold(f, id, '2026-12-31', 'XA')).toEqual(['S20 20 domestic']);
    expect(await sold(f, id, '2027-01-01', 'XA')).toEqual(['S20 21 domestic']);
    expect(await holdings(f)).toEqual(before);
  });

  it('is of that one entity: settings and registrations of another do not reach it', async () => {
    const f = await fresh();
    const one = await sweden(f);
    const two = await sweden(f, OTHER_SELLER);
    await setSettings(f.ctx, { legalEntityId: two, expectedVersion: 1, defaultSalesCode: 'S12' });
    await createRegistration(f.ctx, {
      legalEntityId: two,
      country: 'DE',
      scheme: 'oss',
      validFrom: '2026-01-01',
    });
    const [a, b] = [await taxContextFor(f.db, one, DAY), await taxContextFor(f.db, two, DAY)];
    expect([a.entity.id, a.context.defaultCode, a.registrations]).toEqual([one, 'S25', []]);
    expect([b.entity.id, b.context.defaultCode, b.registrations.length]).toEqual([two, 'S12', 1]);
    // An archived entity has documents to show: whether it may get new ones is the caller's rule.
    await setEntityArchived(f.ctx, { id: one, archived: true });
    expect((await taxContextFor(f.db, one, DAY)).context.codes).toEqual(a.context.codes);
  });
});

// ---------- the VAT number ----------

const DAY_MS = 86_400_000;
/** The moment the ages count from, read once: midnight during a test changes no expected day. */
const START = Date.now();
const agoOf = (ageDays: number) => new Date(START - ageDays * DAY_MS).toISOString();
const unavailable = { valid: null, issue: 'vat_check_unavailable' };

/** An adapter that answers `status` as of `ageDays` ago and records what it was asked. */
function vies(status: ViesAnswer['status'], ageDays = 0): ViesAdapter & { calls: ViesQuery[] } {
  const calls: ViesQuery[] = [];
  return {
    source: 'vies',
    calls,
    check: async (query) => {
      calls.push(query);
      return { status, checkedAt: agoOf(ageDays), requestIdentifier: `vies-${ageDays}` };
    },
  };
}
/** What a posting is told of the check the adapter answered `ageDays` ago. */
const checkOf = (ageDays: number) => ({
  requestIdentifier: `vies-${ageDays}`,
  day: agoOf(ageDays).slice(0, 10),
});
/** Stores the check the entity got `ageDays` ago. */
async function stored(
  f: Fixture,
  legalEntityId: string,
  status: 'valid' | 'invalid',
  ageDays: number,
): Promise<void> {
  await checkVatNumber(
    f.ctx,
    { vatNumber: BUYER, requester: { legalEntityId }, maxAgeDays: 0 },
    { adapter: vies(status, ageDays) },
  );
}
/** The calls counted against the day's cap and the stored checks. */
const counted = async (f: Fixture) =>
  (
    await sql(
      f.t,
      `select (select count(*) from tenant.tax_vat_checks)::int as checks,
              (select count(*) from tenant.audit_log where action = 'finance.vat.asked')::int as asked`,
    )
  )[0];
const ask = (
  f: Fixture,
  legalEntityId: string,
  how: BuyerVatQuestion['ask'],
  adapter: ViesAdapter | null,
  vatNumber = BUYER,
) => buyerVatValid(f.ctx, { vatNumber, legalEntityId, ask: how }, { adapter });

describe('the VAT number of the buyer, for a posting', () => {
  it('asks VIES once as the seller and keeps the answer for the next posting', async () => {
    const f = await fresh();
    const id = await sweden(f);
    const now = vies('valid');
    expect(await ask(f, id, 'posting', now, ' de 123.456-788')).toEqual({
      valid: true,
      check: checkOf(0),
    });
    expect(now.calls).toEqual([
      { country: 'DE', number: BUYER, requester: { country: 'SE', number: SELLER } },
    ]);
    expect(await ask(f, id, 'posting', now)).toEqual({ valid: true, check: checkOf(0) });
    expect(now.calls).toHaveLength(1);
    expect(await counted(f)).toEqual({ checks: 1, asked: 1 });
  });

  it('an invalid answer is no', async () => {
    const f = await fresh();
    const id = await sweden(f);
    expect(await ask(f, id, 'posting', vies('invalid'))).toEqual({
      valid: false,
      check: checkOf(0),
    });
  });

  it('a valid check of 20 days answers without a call, one of 31 days is asked again', async () => {
    const f = await fresh();
    const id = await sweden(f);
    await stored(f, id, 'valid', 31);
    const no = vies('invalid', 20);
    expect(await ask(f, id, 'posting', no)).toEqual({ valid: false, check: checkOf(20) });
    expect(no.calls).toHaveLength(1);

    const other = await sweden(f, OTHER_SELLER);
    await stored(f, other, 'valid', 20);
    const silent = vies('unavailable');
    expect(await ask(f, other, 'posting', silent)).toEqual({ valid: true, check: checkOf(20) });
    expect(silent.calls).toEqual([]);
  });

  it('VIES unavailable: a valid check of up to 365 days is enough, no check is not', async () => {
    const f = await fresh();
    const down = vies('unavailable');
    const none = await sweden(f, OTHER_SELLER);
    expect(await ask(f, none, 'posting', down)).toEqual(unavailable);
    const id = await sweden(f);
    await stored(f, id, 'valid', 366);
    expect(await ask(f, id, 'posting', down)).toEqual(unavailable);
    await stored(f, id, 'valid', 60);
    expect(await ask(f, id, 'posting', down)).toEqual({ valid: true, check: checkOf(60) });
    expect(down.calls).toHaveLength(3);
    // Switched off (`VIES_SOURCE=off`): the same, with nobody to ask.
    expect(await ask(f, id, 'posting', null)).toEqual({ valid: true, check: checkOf(60) });
    expect(await ask(f, none, 'posting', null)).toEqual(unavailable);
  });

  it('VIES unavailable: an older valid check does not pass over a newer invalid one', async () => {
    const f = await fresh();
    const id = await sweden(f);
    await stored(f, id, 'valid', 60);
    await stored(f, id, 'invalid', 10);
    const down = vies('unavailable');
    expect(await ask(f, id, 'posting', down)).toEqual(unavailable);
    expect(down.calls).toHaveLength(1);
  });

  it("the day's calls used up is as VIES unavailable, and nobody is asked", async () => {
    const f = await fresh();
    const [known, unknown] = [await sweden(f), await sweden(f, OTHER_SELLER)];
    await stored(f, known, 'valid', 60);
    f.ctx = { ...f.ctx, limits: { ...f.ctx.limits, [VAT_CHECKS_LIMIT_KEY]: 0 } };
    const now = vies('valid');
    expect(await ask(f, known, 'posting', now)).toEqual({ valid: true, check: checkOf(60) });
    expect(await ask(f, unknown, 'posting', now)).toEqual(unavailable);
    expect(now.calls).toEqual([]);
    expect(await counted(f)).toEqual({ checks: 1, asked: 1 });
  });

  it('any other refusal or failure goes through', async () => {
    const f = await fresh();
    const id = await sweden(f);
    const broken: ViesAdapter = {
      source: 'vies',
      check: () => Promise.reject(new Error('the adapter broke')),
    };
    await expect(ask(f, id, 'posting', broken)).rejects.toThrow('the adapter broke');
    const bare = await entity(f, 'SE');
    for (const how of ['posting', 'draft'] as const) {
      expect(await refusalOf(() => ask(f, bare, how, broken)), how).toEqual(
        issue('legalEntityId', 'pack_not_applied'),
      );
    }
  });
});

describe('the VAT number of the buyer, for a draft', () => {
  it('goes by the stored checks of the last 30 days and never calls or writes', async () => {
    const f = await fresh();
    const now = vies('valid');
    const id = await sweden(f);
    expect(await ask(f, id, 'draft', now)).toEqual({ valid: null });
    await stored(f, id, 'valid', 31);
    expect(await ask(f, id, 'draft', now)).toEqual({ valid: null });
    await stored(f, id, 'valid', 20);
    const before = [await holdings(f), await counted(f)];
    expect(await ask(f, id, 'draft', now)).toEqual({ valid: true });
    expect(await ask(f, id, 'draft', null)).toEqual({ valid: true });
    expect([await holdings(f), await counted(f)]).toEqual(before);
    await stored(f, id, 'invalid', 2);
    expect(await ask(f, id, 'draft', now)).toEqual({ valid: false });
    expect(now.calls).toEqual([]);
  });

  it('sees what its posting will: only checks the same seller asked for', async () => {
    const f = await fresh();
    const [one, two] = [await sweden(f), await sweden(f, OTHER_SELLER)];
    await stored(f, two, 'valid', 5);
    const down = vies('unavailable');
    expect(await ask(f, one, 'draft', down)).toEqual({ valid: null });
    expect(await ask(f, one, 'posting', down)).toEqual(unavailable);
    expect(await ask(f, two, 'draft', down)).toEqual({ valid: true });
    const elsewhere = await fresh();
    expect(await ask(elsewhere, await sweden(elsewhere), 'draft', down)).toEqual({ valid: null });
  });

  it('of an archived entity is still answered, a posting of it is refused', async () => {
    const f = await fresh();
    const id = await sweden(f);
    await setEntityArchived(f.ctx, { id, archived: true });
    const now = vies('valid');
    expect(await ask(f, id, 'draft', now)).toEqual({ valid: null });
    await stored(f, await sweden(f, OTHER_SELLER), 'valid', 20);
    expect(await ask(f, id, 'draft', now)).toEqual({ valid: true });
    expect(await refusalOf(() => ask(f, id, 'posting', now))).toEqual(
      issue('legalEntityId', 'archived'),
    );
    expect(now.calls).toEqual([]);
  });
});

describe('a text that is no VAT number', () => {
  it('is not valid, for a draft and for a posting, and nobody is asked', async () => {
    const f = await fresh();
    const id = await sweden(f);
    const now = vies('valid');
    for (const text of ['', 'DE1', '123456788', 'CHE123456788', 'none']) {
      for (const how of ['draft', 'posting'] as const) {
        expect(await ask(f, id, how, now, text), `${how} ${text}`).toEqual({ valid: false });
      }
    }
    expect(now.calls).toEqual([]);
    expect(await counted(f)).toEqual({ checks: 0, asked: 0 });
  });
});
