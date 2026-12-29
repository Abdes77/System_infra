// The invoicing settings of a legal entity (T15IS11a, docs/design/part-15.md 3.3 and 4.6): the
// defaults without a row, set and get, every refusal with its path and code and nothing written,
// one audit row and one event per write, and the races: two sets at one version, the first row
// made twice, and a set beside an archive in both orders, each order forced with a held lock. Then
// the procedures `invoicing.settings.get` and `.set` on top (T15IS11b), through the API: who may
// call them, the bounds of the contract and each refusal as its code.

import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, withConn } from '@erp/db/testing';
import type { LegalEntity } from '@erp/records/entities';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { InvoicingConflict, InvoicingNotFound } from '../../src/invoicing/errors.ts';
import {
  type InvoicingSettings,
  type InvoicingSettingsPatch,
  invoicingSettingsOf,
  setInvoicingSettings,
} from '../../src/invoicing/settings.ts';
import { MoneyEntityNotFound, setEntityArchived } from '../../src/money/entities.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { type Member, objectOf } from '../procedures/support.ts';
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

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** What the settings functions throw instead of running, while a test sets it. */
const fault = vi.hoisted(() => ({ error: null as Error | null }));
vi.mock('../../src/invoicing/settings.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/invoicing/settings.ts')>();
  const faulty =
    <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      if (fault.error) throw fault.error;
      return fn(...args);
    };
  return {
    ...real,
    invoicingSettingsOf: faulty(real.invoicingSettingsOf),
    setInvoicingSettings: faulty(real.setInvoicingSettings),
  };
});
afterEach(() => {
  fault.error = null;
});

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

describe('invoicing.settings.* through the API', () => {
  const GET = 'invoicing.settings.get';
  const SET = 'invoicing.settings.set';
  /** A workspace of these cases alone: they switch its feature off and let its payment run late. */
  let own: InvoicingWorkspace;
  beforeAll(async () => {
    own = await invoicingWorkspace();
  }, 120_000);
  afterAll(async () => {
    if (own) await purgeTenant(own.ws.tenantId);
  });

  interface Refusal {
    code?: string;
    data?: { reason?: string; issues?: unknown };
  }
  /** Calls as a member of `w`; an app made here reads the tenant's state anew. */
  const client = (m: Member, w: InvoicingWorkspace = a) => {
    const as = testApp().as(m.session, w.ws.host);
    return async (path: string, input?: unknown) => {
      const { status, data } = await as.call(path, input);
      return { status, data: data as InvoicingSettings & Refusal };
    };
  };

  it('a member reads the defaults, an admin sets, and the member reads what was set', async () => {
    const entity = await a.addEntity();
    const legalEntityId = entity.id;
    const member = client(a.ws.members.viewer);
    const admin = client(a.ws.members.admin);
    expect(await member(GET, { legalEntityId })).toEqual({
      status: 200,
      data: { legalEntityId, ...DEFAULTS, version: 0, updatedAt: null },
    });
    const patch = {
      paymentTermsDays: 20,
      accounts: [{ kind: 'iban', account: 'SE45 5000 0000 0583 9825 7466', bic: 'ESSESESS' }],
      ocr: true,
      peppolId: '0088:7300010000001',
      printPageId: TENANT_PAGE,
      emailPageId: null,
      footer: { en: 'Thank you' },
    };
    const saved = await admin(SET, { legalEntityId, patch });
    expect(saved).toEqual({
      status: 200,
      data: {
        legalEntityId,
        ...patch,
        accounts: [{ kind: 'iban', account: 'SE4550000000058398257466', bic: 'ESSESESS' }],
        version: 1,
        updatedAt: expect.any(String),
      },
    });
    expect(await member(GET, { legalEntityId })).toEqual(saved);
    const { audit } = await traceOf(entity);
    expect(audit.map((x) => x.actor_user_id)).toEqual([a.ws.members.admin.userId]);
  });

  it("a member's set is FORBIDDEN and writes nothing", async () => {
    const entity = await a.addEntity();
    for (const role of ['sales', 'viewer', 'limited'] as const) {
      const res = await client(a.ws.members[role])(SET, {
        legalEntityId: entity.id,
        patch: { ocr: true },
      });
      expect([res.status, res.data.code], role).toEqual([403, 'FORBIDDEN']);
    }
    expect(await traceOf(entity)).toEqual(NOTHING);
  });

  it('with the feature off both are NOT_FOUND, for an admin too', async () => {
    const legalEntityId = own.entity.id;
    await overrideFeatures(own.ws.tenantId, { 'invoicing.core': false });
    try {
      const admin = client(own.ws.members.admin, own);
      for (const [path, input] of [
        [GET, { legalEntityId }],
        [SET, { legalEntityId, patch: { ocr: true } }],
      ] as const) {
        const res = await admin(path, input);
        expect([res.status, res.data.code], path).toEqual([404, 'NOT_FOUND']);
      }
    } finally {
      await overrideFeatures(own.ws.tenantId, { 'invoicing.core': true });
    }
    expect(await traceOf(own.entity, own)).toEqual(NOTHING);
  });

  it('in a read-only workspace the read answers and the set is TENANT_READ_ONLY', async () => {
    const legalEntityId = own.entity.id;
    /** The day the unpaid period began, `days` back; null for a paid workspace. */
    const overdue = (days: number | null) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
           values ($1::uuid, now() - make_interval(days => $2::int), now())
           on conflict (tenant_id) do update
             set past_due_since = excluded.past_due_since, updated_at = now()`,
          [own.ws.tenantId, days],
        ),
      );
    // Read-only from day 14, shut from day 30.
    await overdue(15);
    try {
      const admin = client(own.ws.members.admin, own);
      expect(await admin(GET, { legalEntityId })).toMatchObject({
        status: 200,
        data: { legalEntityId, version: 0 },
      });
      const res = await admin(SET, { legalEntityId, patch: { ocr: true } });
      expect([res.status, res.data.code]).toEqual([402, 'TENANT_READ_ONLY']);
    } finally {
      await overdue(null);
    }
    expect(await traceOf(own.entity, own)).toEqual(NOTHING);
  });

  it("an unknown, a malformed and another tenant's entity are NOT_FOUND, alike", async () => {
    const admin = client(a.ws.members.admin);
    const answers = [];
    for (const legalEntityId of [newId(), b.entity.id, 'E1', '']) {
      answers.push(
        await admin(GET, { legalEntityId }),
        await admin(SET, { legalEntityId, patch: { ocr: true } }),
      );
    }
    expect(answers[0]).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    for (const res of answers) expect(res).toEqual(answers[0]);
  });

  it('a refusal of the rules is VALIDATION with its issues, a stale version CONFLICT with its reason', async () => {
    const entity = await a.addEntity();
    const legalEntityId = entity.id;
    const admin = client(a.ws.members.admin);
    const issuesOf = async (patch: unknown) => {
      const res = await admin(SET, { legalEntityId, patch });
      expect([res.status, res.data.code], JSON.stringify(patch)).toEqual([422, 'VALIDATION']);
      return res.data.data?.issues;
    };
    // The bounds of the contract lie above the limits of the rules, so these reach the rules.
    const account = { kind: 'bankgiro', account: '5050-1055' };
    expect(await issuesOf({ paymentTermsDays: 366 })).toEqual([
      { path: 'patch.paymentTermsDays', code: 'out_of_range' },
    ]);
    expect(await issuesOf({ accounts: [account, account, account, account] })).toEqual([
      { path: 'patch.accounts', code: 'too_many' },
    ]);
    expect(await issuesOf({ footer: { sv: '\u{1F9FE}'.repeat(1001) } })).toEqual([
      { path: 'patch.footer.sv', code: 'too_long' },
    ]);
    expect(await issuesOf({ printPageId: 'deals', peppolId: 'x' })).toEqual([
      { path: 'patch.peppolId', code: 'invalid_peppol_id' },
      { path: 'patch.printPageId', code: 'unknown_page' },
    ]);
    expect(await traceOf(entity)).toEqual(NOTHING);

    await set(entity, { ocr: true });
    for (const version of [{}, { expectedVersion: 0 }, { expectedVersion: 2 }]) {
      const res = await admin(SET, { legalEntityId, ...version, patch: { ocr: false } });
      expect([res.status, res.data.code, res.data.data]).toEqual([
        409,
        'CONFLICT',
        { reason: 'stale_version' },
      ]);
    }
    await setEntityArchived(a.ctx, { id: entity.id, archived: true });
    const archived = await admin(SET, { legalEntityId, expectedVersion: 1, patch: { ocr: false } });
    expect(archived.data.data?.issues).toEqual([{ path: 'legalEntityId', code: 'archived' }]);
    expect((await admin(GET, { legalEntityId })).data).toMatchObject({ ocr: true, version: 1 });
  });

  it('the contract refuses an unknown member and an input past its bounds, writing nothing', async () => {
    const entity = await a.addEntity();
    const legalEntityId = entity.id;
    const admin = client(a.ws.members.admin);
    const languages = (count: number) =>
      Object.fromEntries(
        Array.from({ length: count }, (_, i) => [`en-x${String(i).padStart(3, '0')}`, 'Thanks']),
      );
    const account = { kind: 'bankgiro', account: '5050-1055' };
    const refusedInputs: [string, unknown][] = [
      [GET, undefined],
      [GET, { legalEntityId, extra: 1 }],
      [GET, { legalEntityId: 'x'.repeat(101) }],
      [SET, { legalEntityId: 'x'.repeat(101), patch: { ocr: true } }],
      [SET, { legalEntityId }],
      [SET, { legalEntityId, patch: { ocr: true }, extra: 1 }],
      [SET, { legalEntityId, patch: { ocr: true }, expectedVersion: -1 }],
      // The sender belongs to the deliveries (T15S): it cannot be set here.
      ...[
        { senderId: 'mine' },
        { version: 5 },
        { paymentTermsDays: '30' },
        { accounts: [{ ...account, kind: 'cash' }] },
        { accounts: [{ ...account, owner: 'me' }] },
        { accounts: [{ ...account, account: '1'.repeat(101) }] },
        { accounts: [{ ...account, bic: 'X'.repeat(101) }] },
        { accounts: Array.from({ length: 21 }, () => account) },
        { peppolId: 'x'.repeat(201) },
        { printPageId: 'x'.repeat(101) },
        { emailPageId: 'x'.repeat(101) },
        { footer: { en: 'x'.repeat(4001) } },
        { footer: { ['x'.repeat(36)]: 'x' } },
        { footer: languages(51) },
      ].map((patch): [string, unknown] => [SET, { legalEntityId, patch }]),
    ];
    for (const [path, input] of refusedInputs) {
      const res = await admin(path, input);
      expect(res.status, JSON.stringify(input)?.slice(0, 200)).toBe(400);
    }
    expect(await traceOf(entity)).toEqual(NOTHING);
    // The control: as many languages as the contract allows.
    const most = await admin(SET, { legalEntityId, patch: { footer: languages(50) } });
    expect(most.status, JSON.stringify(most.data)).toBe(200);
    expect(Object.keys(most.data.footer)).toHaveLength(50);
  });

  it('each error class is answered as its code, any other error as an internal one', async () => {
    const legalEntityId = (await a.addEntity()).id;
    const admin = client(a.ws.members.admin);
    const issues = [{ path: 'patch.ocr', code: 'invalid_value' }];
    const cases: [Error, number, string, unknown][] = [
      [new InvoicingNotFound('a private reason'), 404, 'NOT_FOUND', undefined],
      [new MoneyEntityNotFound(), 404, 'NOT_FOUND', undefined],
      [new InvoicingConflict('stale_version'), 409, 'CONFLICT', { reason: 'stale_version' }],
      [new ValidationError(issues), 422, 'VALIDATION', { issues }],
      [new Error('a private reason'), 500, 'INTERNAL_SERVER_ERROR', undefined],
    ];
    for (const [error, status, code, data] of cases) {
      for (const [path, input] of [
        [GET, { legalEntityId }],
        [SET, { legalEntityId, patch: { ocr: true } }],
      ] as const) {
        fault.error = error;
        const res = await admin(path, input);
        expect([res.status, res.data.code, res.data.data], `${path} ${error}`).toEqual([
          status,
          code,
          data,
        ]);
        expect(JSON.stringify(res.data)).not.toContain('private');
      }
    }
  });
});
