// The invoicing settings of a legal entity (T15IS11a, docs/design/part-15.md 3.3 and 4.6): the
// defaults without a row, set and get, every refusal with its path and code and nothing written,
// one audit row and one event per write, and the races: two sets at one version, the first row
// made twice, and a set beside an archive in both orders, each order forced with a held lock.
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import type { LegalEntity } from '@erp/records/entities';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type InvoicingSettings,
  type InvoicingSettingsPatch,
  invoicingSettingsOf,
  setInvoicingSettings,
} from '../../src/invoicing/settings.ts';
import { setEntityArchived } from '../../src/money/entities.ts';
import { objectOf } from '../procedures/support.ts';
import {
  errorOf,
  type InvoicingWorkspace,
  invoicingWorkspace,
  refusal,
  sql,
  TEMPLATE_PAGE,
  TENANT_PAGE,
  whileHeld,
} from './support.ts';

let a: InvoicingWorkspace;
let b: InvoicingWorkspace;

beforeAll(async () => {
  [a, b] = await Promise.all([invoicingWorkspace(), invoicingWorkspace()]);
}, 120_000);
afterAll(async () => {
  for (const w of [a, b]) if (w) await purgeTenant(w.ws.tenantId);
});

const DEFAULTS = {
  paymentTermsDays: 30,
  accounts: [],
  ocr: false,
  peppolId: '',
  printPageId: null,
  emailPageId: null,
  footer: {},
};

const set = (
  entity: LegalEntity,
  patch: InvoicingSettingsPatch,
  expectedVersion?: number,
  w: InvoicingWorkspace = a,
): Promise<InvoicingSettings> =>
  setInvoicingSettings(w.ctx, {
    legalEntityId: entity.id,
    patch,
    ...(expectedVersion === undefined ? {} : { expectedVersion }),
  });
const refused = async (fn: () => Promise<unknown>) => refusal(await errorOf(fn));

/** What the changes of one entity left behind, oldest first, and its stored row. */
async function traceOf(entity: LegalEntity, w: InvoicingWorkspace = a) {
  const { tenantId } = w.ws;
  const audit = await sql<{ action: string; actor_user_id: string; detail: unknown }>(
    tenantId,
    `select action, actor_user_id::text as actor_user_id, detail from tenant.audit_log
      where object_kind = 'invoicing_settings' and object_id::text = $1 order by at, id`,
    [entity.id],
  );
  const events = await sql<{ topic: string; payload: unknown }>(
    tenantId,
    `select topic, payload from tenant.outbox
      where topic like 'invoicing.%' and payload->>'legalEntityId' = $1 order by id`,
    [entity.id],
  );
  const [row] = await sql<{ row: Record<string, unknown> }>(
    tenantId,
    `select to_jsonb(s) as row from tenant.invoicing_settings s where legal_entity_id = $1::uuid`,
    [entity.id],
  );
  return { audit, events, row: row?.row ?? null };
}
const NOTHING = { audit: [], events: [], row: null };

describe('reading', () => {
  it('answers the defaults at version 0 without a row, the same as the table has', async () => {
    const entity = await a.addEntity();
    expect(await invoicingSettingsOf(a.ctx.db, entity.id)).toEqual({
      legalEntityId: entity.id,
      ...DEFAULTS,
      version: 0,
      updatedAt: null,
    });
    // A row that names no value has the defaults of the columns.
    await sql(
      a.ws.tenantId,
      'insert into tenant.invoicing_settings (tenant_id, legal_entity_id) values ($1, $2)',
      [a.ws.tenantId, entity.id],
      true,
    );
    const stored = await invoicingSettingsOf(a.ctx.db, entity.id.toUpperCase());
    expect(stored).toEqual({
      legalEntityId: entity.id,
      ...DEFAULTS,
      version: 1,
      updatedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
    });
  });

  it('answers an archived entity, and a stored page that is no longer published as it is', async () => {
    const entity = await a.addEntity();
    const gone = newId();
    await sql(
      a.ws.tenantId,
      `insert into tenant.invoicing_settings (tenant_id, legal_entity_id, print_page_id)
       values ($1, $2, $3)`,
      [a.ws.tenantId, entity.id, gone],
      true,
    );
    await setEntityArchived(a.ctx, { id: entity.id, archived: true });
    expect(await invoicingSettingsOf(a.ctx.db, entity.id)).toMatchObject({
      printPageId: gone,
      version: 1,
    });
  });
});

describe('setInvoicingSettings', () => {
  it('stores the stored form of every member, with one audit row and one event', async () => {
    const entity = await a.addEntity();
    const values: InvoicingSettingsPatch = {
      paymentTermsDays: 14,
      accounts: [
        { kind: 'iban', account: 'se45 5000 0000 0583 9825 7466', bic: 'essesess' },
        { kind: 'bankgiro', account: '5050-1055' },
        { kind: 'plusgiro', account: '90 19 50-6', bic: '' },
      ],
      ocr: true,
      peppolId: ' iso6523-actorid-upis::0088:7300010000001 ',
      printPageId: TENANT_PAGE,
      emailPageId: TEMPLATE_PAGE.toUpperCase(),
      footer: { en: 'Thank you', sv: 'Tack', de: ' ' },
    };
    const stored = {
      paymentTermsDays: 14,
      accounts: [
        { kind: 'iban', account: 'SE4550000000058398257466', bic: 'ESSESESS' },
        { kind: 'bankgiro', account: '50501055' },
        { kind: 'plusgiro', account: '9019506' },
      ],
      ocr: true,
      peppolId: '0088:7300010000001',
      printPageId: TENANT_PAGE,
      emailPageId: TEMPLATE_PAGE,
      footer: { en: 'Thank you', sv: 'Tack' },
    };
    const first = await set(entity, values);
    expect(first).toEqual({
      legalEntityId: entity.id,
      ...stored,
      version: 1,
      updatedAt: expect.any(String),
    });
    expect(await invoicingSettingsOf(a.ctx.db, entity.id)).toEqual(first);
    const { audit, events, row } = await traceOf(entity);
    expect(audit).toEqual([
      {
        action: 'invoicing.settings.set',
        actor_user_id: a.ctx.actor.userId,
        detail: {
          changes: Object.fromEntries(
            Object.entries(stored).map(([key, value]) => [
              key,
              [DEFAULTS[key as keyof typeof DEFAULTS], value],
            ]),
          ),
        },
      },
    ]);
    expect(events).toEqual([
      { topic: 'invoicing.settings.changed', payload: { legalEntityId: entity.id } },
    ]);
    expect(row).toMatchObject({ sender_id: '', updated_by: a.ctx.actor.userId });
  });

  it('writes only the members sent and audits only those that changed', async () => {
    const entity = await a.addEntity();
    await set(entity, { paymentTermsDays: 10, footer: { en: 'Kept' } });
    // The sender belongs to the deliveries: a set neither changes nor answers it, not even when sent.
    await sql(
      a.ws.tenantId,
      `update tenant.invoicing_settings set sender_id = 'billing' where legal_entity_id = $1`,
      [entity.id],
      true,
    );
    const sent = { paymentTermsDays: 10, ocr: true, senderId: 'mine' } as InvoicingSettingsPatch;
    const second = await set(entity, sent, 1);
    expect(second).toMatchObject({
      paymentTermsDays: 10,
      ocr: true,
      footer: { en: 'Kept' },
      version: 2,
    });
    expect(second).not.toHaveProperty('senderId');
    const { audit, events, row } = await traceOf(entity);
    expect(audit.map((x) => x.detail)).toEqual([
      { changes: { paymentTermsDays: [30, 10], footer: [{}, { en: 'Kept' }] } },
      { changes: { ocr: [false, true] } },
    ]);
    expect(events).toHaveLength(2);
    expect(row).toMatchObject({ sender_id: 'billing', version: 2 });
    // Every member can be emptied again.
    const cleared = await set(entity, { ...DEFAULTS }, 2);
    expect(cleared).toMatchObject({ ...DEFAULTS, version: 3 });
  });

  it('writes nothing for a patch that changes nothing', async () => {
    const entity = await a.addEntity();
    expect(await set(entity, {})).toMatchObject({ ...DEFAULTS, version: 0 });
    expect(await set(entity, { paymentTermsDays: 30, accounts: [] }, 0)).toMatchObject({
      version: 0,
    });
    expect(await traceOf(entity)).toEqual(NOTHING);
    const footer = { sv: 'Tack', en: 'Thanks' };
    const stored = await set(entity, { footer }, 0);
    expect(await set(entity, { footer: { en: 'Thanks', sv: 'Tack' } }, 1)).toEqual(stored);
    // `-0` of a JSON body is the stored 0.
    const zero = await set(entity, { paymentTermsDays: 0 }, 1);
    expect(await set(entity, { paymentTermsDays: -0 }, 2)).toEqual(zero);
    expect((await traceOf(entity)).audit).toHaveLength(2);
  });

  it('refuses a missing or stale version of an existing row, and a version of a row that is not there', async () => {
    const entity = await a.addEntity();
    const stale = { conflict: 'stale_version' };
    expect(await refused(() => set(entity, { ocr: true }, 1))).toEqual(stale);
    expect(await traceOf(entity)).toEqual(NOTHING);
    await set(entity, { ocr: true });
    await set(entity, { paymentTermsDays: 5 }, 1);
    const before = await traceOf(entity);
    for (const version of [undefined, 0, 1, 3]) {
      expect(await refused(() => set(entity, { paymentTermsDays: 6 }, version))).toEqual(stale);
    }
    // Also when the patch would change nothing: the caller judged by another version.
    expect(await refused(() => set(entity, { paymentTermsDays: 5 }, 1))).toEqual(stale);
    expect(await traceOf(entity)).toEqual(before);
  });
});

describe('refusals', () => {
  const iban = (account: string, bic?: string) => ({
    accounts: [{ kind: 'iban' as const, account, ...(bic === undefined ? {} : { bic }) }],
  });
  const giro = (kind: 'bankgiro' | 'plusgiro', account: string) => ({
    accounts: [{ kind, account }],
  });
  const wrong = (value: unknown) => value as InvoicingSettingsPatch;

  it('refuses every wrong member with its path and code, writing nothing', async () => {
    const entity = await a.addEntity();
    const account = 'accounts.0';
    const cases: [InvoicingSettingsPatch, string, string][] = [
      [{ paymentTermsDays: -1 }, 'paymentTermsDays', 'out_of_range'],
      [{ paymentTermsDays: 366 }, 'paymentTermsDays', 'out_of_range'],
      [{ paymentTermsDays: 1.5 }, 'paymentTermsDays', 'out_of_range'],
      [{ paymentTermsDays: Number.NaN }, 'paymentTermsDays', 'out_of_range'],
      [wrong({ paymentTermsDays: '30' }), 'paymentTermsDays', 'out_of_range'],
      [wrong({ paymentTermsDays: null }), 'paymentTermsDays', 'out_of_range'],
      [wrong({ accounts: {} }), 'accounts', 'invalid_value'],
      [
        { accounts: Array.from({ length: 4 }, () => ({ kind: 'bankgiro', account: 'x' })) },
        'accounts',
        'too_many',
      ],
      [wrong({ accounts: [null] }), account, 'invalid_account'],
      [wrong({ accounts: [{ kind: 'toString', account: '18' }] }), account, 'invalid_account'],
      [wrong({ accounts: [{ kind: 'iban', account: 5 }] }), account, 'invalid_account'],
      // One digit off, two digits swapped, a length no IBAN has, no country, letters outside A to Z.
      [iban('SE45 5000 0000 0583 9825 7467'), account, 'invalid_account'],
      [iban('GB82 WEST 1234 5698 7645 32'), account, 'invalid_account'],
      [iban('SE45 5000'), account, 'invalid_account'],
      [iban('4545 5000 0000 0583 9825 7466'), account, 'invalid_account'],
      [iban('SE45 5000 0000 0583 9825 746é'), account, 'invalid_account'],
      // Check digits 98 written as 01: the same remainder, but no IBAN has them.
      [iban('SE0150000000058390000066'), account, 'invalid_account'],
      [iban(''), account, 'invalid_account'],
      [giro('bankgiro', '5050-1056'), account, 'invalid_account'],
      [giro('bankgiro', '505016'), account, 'invalid_account'],
      [giro('bankgiro', '505010553'), account, 'invalid_account'],
      [giro('plusgiro', '90 19 50-7'), account, 'invalid_account'],
      [giro('plusgiro', '0'), account, 'invalid_account'],
      [giro('plusgiro', '123456782'), account, 'invalid_account'],
      [giro('plusgiro', '１８'), account, 'invalid_account'],
      [iban('SE4550000000058398257466', 'ESSE'), account, 'invalid_bic'],
      [iban('SE4550000000058398257466', 'ESSE5ESS'), account, 'invalid_bic'],
      [iban('SE4550000000058398257466', 'ESSESESSXX'), account, 'invalid_bic'],
      [wrong({ ocr: 'yes' }), 'ocr', 'invalid_value'],
      [{ peppolId: '0088:7300010000002' }, 'peppolId', 'invalid_peppol_id'],
      [{ peppolId: '7300010000001' }, 'peppolId', 'invalid_peppol_id'],
      [{ peppolId: '0002:\uD800' }, 'peppolId', 'invalid_peppol_id'],
      [wrong({ peppolId: null }), 'peppolId', 'invalid_peppol_id'],
      [{ printPageId: newId() }, 'printPageId', 'unknown_page'],
      [{ emailPageId: newId() }, 'emailPageId', 'unknown_page'],
      [{ printPageId: 'deals' }, 'printPageId', 'unknown_page'],
      // Objects of the published configuration that are no page, and the template itself.
      [{ printPageId: objectOf('record_type', 'deal').id }, 'printPageId', 'unknown_page'],
      [{ emailPageId: objectOf('role', 'sales').id }, 'emailPageId', 'unknown_page'],
      [{ printPageId: a.ws.pin.templateId }, 'printPageId', 'unknown_page'],
      [wrong({ footer: 'Thank you' }), 'footer', 'invalid_value'],
      [wrong({ footer: null }), 'footer', 'invalid_value'],
      [wrong({ footer: ['a'] }), 'footer', 'invalid_value'],
      [wrong({ footer: { en: 1 } }), 'footer', 'invalid_value'],
      [{ footer: { English: 'a' } }, 'footer', 'invalid_value'],
      [{ footer: { en: 'a\u0000b' } }, 'footer', 'invalid_value'],
      [{ footer: { en: 'a\uD800' } }, 'footer', 'invalid_value'],
      [{ footer: { en: 'ok', sv: 'x'.repeat(1001) } }, 'footer.sv', 'too_long'],
    ];
    for (const [patch, path, code] of cases) {
      expect(await refused(() => set(entity, patch)), JSON.stringify(patch)).toEqual([
        { path: `patch.${path}`, code },
      ]);
    }
    expect(await traceOf(entity)).toEqual(NOTHING);
  });

  it('names every wrong member at once, and one good member does not save the rest', async () => {
    const entity = await a.addEntity();
    const patch: InvoicingSettingsPatch = {
      paymentTermsDays: 400,
      ocr: true,
      accounts: [
        { kind: 'bankgiro', account: '991-2346' },
        { kind: 'plusgiro', account: '19', bic: 'no' },
      ],
      printPageId: newId(),
    };
    expect(await refused(() => set(entity, patch))).toEqual([
      { path: 'patch.paymentTermsDays', code: 'out_of_range' },
      { path: 'patch.accounts.1', code: 'invalid_account' },
      { path: 'patch.accounts.1', code: 'invalid_bic' },
      { path: 'patch.printPageId', code: 'unknown_page' },
    ]);
    expect(await traceOf(entity)).toEqual(NOTHING);
  });

  it('accepts published account numbers and the edges of every limit', async () => {
    const entity = await a.addEntity();
    let { version } = await invoicingSettingsOf(a.ctx.db, entity.id);
    const save = async (patch: InvoicingSettingsPatch) => {
      const after = await set(entity, patch, version);
      expect(after.version).toBe(version + 1);
      version = after.version;
      return after;
    };
    // The examples of the IBAN registry: the shortest (Norway) and one of the longest (Malta) too.
    for (const account of [
      'GB82 WEST 1234 5698 7654 32',
      'DE89 3704 0044 0532 0130 00',
      'NO93 8601 1117 947',
      'MT84 MALT 0110 0001 2345 MTLC AST0 01S',
    ]) {
      const { accounts } = await save(iban(account, 'DEUT DE FF 500'));
      expect(accounts).toEqual([
        { kind: 'iban', account: account.replaceAll(' ', ''), bic: 'DEUTDEFF500' },
      ]);
    }
    await save(giro('bankgiro', '991-2346'));
    await save(giro('plusgiro', '1-8'));
    await save(giro('plusgiro', '1234567-4'));
    await save({ paymentTermsDays: 0 });
    await save({ paymentTermsDays: 365 });
    // Characters, not UTF-16 units.
    await save({ footer: { sv: '\u{1F9FE}'.repeat(1000) } });
    await save({ peppolId: '0007:5567037485' });
    expect((await save({ peppolId: '' })).peppolId).toBe('');
  });
});

describe('the entity', () => {
  it('refuses an archived entity, and takes it again once restored', async () => {
    const entity = await a.addEntity();
    await setEntityArchived(a.ctx, { id: entity.id, archived: true });
    expect(await refused(() => set(entity, { ocr: true }))).toEqual([
      { path: 'legalEntityId', code: 'archived' },
    ]);
    expect(await traceOf(entity)).toEqual(NOTHING);
    await setEntityArchived(a.ctx, { id: entity.id, archived: false });
    expect(await set(entity, { ocr: true })).toMatchObject({ ocr: true, version: 1 });
  });

  it("answers another tenant's entity like an unknown or malformed id, and leaves it alone", async () => {
    const foreign = await b.addEntity();
    await set(foreign, { paymentTermsDays: 7 }, undefined, b);
    const before = await traceOf(foreign, b);
    for (const id of [foreign.id, newId(), 'E1', '']) {
      expect(await refused(() => invoicingSettingsOf(a.ctx.db, id))).toBe('NOT_FOUND');
      for (const patch of [{ ocr: true }, { paymentTermsDays: 999 }]) {
        expect(
          await refused(() =>
            setInvoicingSettings(a.ctx, { legalEntityId: id, expectedVersion: 1, patch }),
          ),
        ).toBe('NOT_FOUND');
      }
    }
    expect(await traceOf(foreign, b)).toEqual(before);
    expect(await traceOf(foreign, a)).toEqual(NOTHING);
  });
});

describe('races', () => {
  /** The one that won and the one that lost of two concurrent calls. */
  const settled = async (calls: Promise<InvoicingSettings>[]) => {
    const results = await Promise.allSettled(calls);
    return {
      won: results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
      lost: results.flatMap((r) => (r.status === 'rejected' ? [refusal(r.reason)] : [])),
    };
  };

  it('two sets at one version: one is written, the other is a stale_version', async () => {
    const entity = await a.addEntity();
    await set(entity, { ocr: true });
    // Both wait for the held row, so both read it only once the lock is free.
    const { answers } = await whileHeld(
      a.ws.tenantId,
      'select 1 from tenant.invoicing_settings where legal_entity_id = $1 for update',
      [entity.id],
      async ({ waiter, waiterOf }) => {
        const one = set(entity, { paymentTermsDays: 11 }, 1);
        const first = await waiter();
        const two = set(entity, { paymentTermsDays: 22 }, 1);
        await waiterOf(first);
        return { answers: settled([one, two]) };
      },
    );
    const { won, lost } = await answers;
    expect(won).toEqual([expect.objectContaining({ paymentTermsDays: 11, version: 2 })]);
    expect(lost).toEqual([{ conflict: 'stale_version' }]);
    expect(await invoicingSettingsOf(a.ctx.db, entity.id)).toEqual(won[0]);
    expect((await traceOf(entity)).audit).toHaveLength(2);
  });

  it('two first sets: one makes the row, the other is a stale_version', async () => {
    for (let round = 0; round < 5; round += 1) {
      const entity = await a.addEntity();
      const { won, lost } = await settled([
        set(entity, { paymentTermsDays: 11 }),
        set(entity, { ocr: true }),
      ]);
      expect(won).toHaveLength(1);
      expect(won[0]?.version).toBe(1);
      expect(lost).toEqual([{ conflict: 'stale_version' }]);
      expect(await invoicingSettingsOf(a.ctx.db, entity.id)).toEqual(won[0]);
      const trace = await traceOf(entity);
      expect([trace.audit.length, trace.events.length]).toEqual([1, 1]);
    }
  });

  it('an insert that loses to an uncommitted first row is a stale_version', async () => {
    const entity = await a.addEntity();
    // The other writer's row is not visible yet: the set finds no row and waits at its insert.
    const { answer } = await whileHeld(
      a.ws.tenantId,
      `insert into tenant.invoicing_settings (tenant_id, legal_entity_id, payment_terms_days)
       values ($1, $2, 3) returning 1`,
      [a.ws.tenantId, entity.id],
      async ({ waiter }) => {
        const call = refused(() => set(entity, { ocr: true }));
        await waiter();
        return { answer: call };
      },
      true,
    );
    expect(await answer).toEqual({ conflict: 'stale_version' });
    const { audit, events, row } = await traceOf(entity);
    expect([audit, events]).toEqual([[], []]);
    expect(row).toMatchObject({ payment_terms_days: 3, ocr: false, version: 1 });
  });

  it('an archive that comes first refuses the set', async () => {
    const entity = await a.addEntity();
    const [archived, answer] = await whileHeld(
      a.ws.tenantId,
      'select 1 from tenant.legal_entities where id = $1 for update',
      [entity.id],
      async ({ waiter, waiterOf }) => {
        const archive = setEntityArchived(a.ctx, { id: entity.id, archived: true });
        const first = await waiter();
        const call = refused(() => set(entity, { ocr: true }));
        await waiterOf(first);
        return [archive, call] as const;
      },
    );
    expect((await archived).archivedAt).not.toBeNull();
    expect(await answer).toEqual([{ path: 'legalEntityId', code: 'archived' }]);
    expect(await traceOf(entity)).toEqual(NOTHING);
  });

  it('an archive that comes second waits for the set', async () => {
    const entity = await a.addEntity();
    await set(entity, { ocr: true });
    const [call, archived] = await whileHeld(
      a.ws.tenantId,
      'select 1 from tenant.invoicing_settings where legal_entity_id = $1 for update',
      [entity.id],
      async ({ waiter, waiterOf }) => {
        // The set holds the entity `for share` and waits for its settings row.
        const saved = set(entity, { paymentTermsDays: 9 }, 1);
        const first = await waiter();
        const archive = setEntityArchived(a.ctx, { id: entity.id, archived: true });
        await waiterOf(first);
        return [saved, archive] as const;
      },
    );
    expect(await call).toMatchObject({ paymentTermsDays: 9, version: 2 });
    expect((await archived).archivedAt).not.toBeNull();
    expect(await refused(() => set(entity, { paymentTermsDays: 8 }, 2))).toEqual([
      { path: 'legalEntityId', code: 'archived' },
    ]);
  });
});
