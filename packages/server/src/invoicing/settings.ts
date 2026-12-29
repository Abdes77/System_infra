// The invoicing settings of a legal entity (design part 15, 3.3 and 4.6; Q15.62): payment terms,
// the accounts an invoice is paid to, the OCR reference, the Peppol id, the pages of the printed
// invoice and of its email, and the footer. An entity without a row has the defaults of migration
// 1521 at version 0; the first set makes the row. A set is one `commitChange`: it holds the
// entity's row `for share` (so an archive waits for it, or it sees the archive) and the settings
// row `for update` (so two sets run one after the other). The published configuration is read
// before the transaction, never inside it: that read takes a connection of its own. The column
// `sender_id` belongs to the deliveries (T15S) and is neither taken nor answered here. Server
// only; the procedures `invoicing.settings.*` call these (T15IS11b).
import { isDeepStrictEqual } from 'node:util';
import { ConfigConflictError, effectiveConfig, LANGUAGE_PATTERN } from '@erp/config';
import { loadConfigInput } from '@erp/config/server';
import {
  commitChange,
  type JsonObject,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { ocrOk, parseParticipantId } from '@erp/einvoice';
import type { LanguageMap } from '@erp/tax';
import { getEntityFor, type MoneyCallContext, MoneyEntityNotFound } from '../money/entities.ts';
import { InvoicingConflict } from './errors.ts';

export type InvoicingAccountKind = 'iban' | 'bankgiro' | 'plusgiro';

/** An account an invoice is paid to, stored without spaces and hyphens, letters in upper case. */
export interface InvoicingAccount {
  kind: InvoicingAccountKind;
  account: string;
  bic?: string;
}

/** The members a caller can set. */
export interface InvoicingSettingsValues {
  /** Days from the invoice date to the due date, 0 to 365. */
  paymentTermsDays: number;
  /** At most `INVOICING_ACCOUNTS_MAX`. */
  accounts: InvoicingAccount[];
  /** Whether an invoice carries an OCR payment reference. */
  ocr: boolean;
  /** `scheme:id`, or empty. */
  peppolId: string;
  /** The page an invoice is printed with; null for the built-in one. */
  printPageId: string | null;
  /** The page the email of an invoice is made from; null for the built-in one. */
  emailPageId: string | null;
  /** Language to text; `{}` for none. */
  footer: LanguageMap;
}
export type InvoicingSettingsPatch = Partial<InvoicingSettingsValues>;

export interface InvoicingSettings extends InvoicingSettingsValues {
  legalEntityId: string;
  /** 0 while the entity has no row of its own. */
  version: number;
  /** ISO 8601 in UTC; null while the entity has no row of its own. */
  updatedAt: string | null;
}

export const INVOICING_TERMS_MAX = 365;
export const INVOICING_ACCOUNTS_MAX = 3;
/** Characters of the footer in one language. */
export const INVOICING_FOOTER_MAX = 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The column defaults of migration 1521. */
const defaults = (): InvoicingSettingsValues => ({
  paymentTermsDays: 30,
  accounts: [],
  ocr: false,
  peppolId: '',
  printPageId: null,
  emailPageId: null,
  footer: {},
});

/** Each member with its column and type, in the order the audit lists them. */
const COLUMNS = {
  paymentTermsDays: ['payment_terms_days', 'smallint'],
  accounts: ['accounts', 'jsonb'],
  ocr: ['ocr', 'boolean'],
  peppolId: ['peppol_id', 'text'],
  printPageId: ['print_page_id', 'uuid'],
  emailPageId: ['email_page_id', 'uuid'],
  footer: ['footer', 'jsonb'],
} as const satisfies Record<keyof InvoicingSettingsValues, readonly [string, string]>;
type Member = keyof typeof COLUMNS;
const MEMBERS = Object.keys(COLUMNS) as Member[];

// ---------- rules ----------

type Issue = (path: string, code: string) => void;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Text PostgreSQL does not store as given: a NUL character or half of a surrogate pair. */
export const unstorable = (value: string): boolean =>
  value.includes('\u0000') || /\p{Cs}/u.test(value);

/** An account number or BIC as stored: no spaces, no hyphens, upper case. */
const compact = (value: unknown): string =>
  typeof value === 'string' ? value.replace(/[\s-]/g, '').toUpperCase() : '';

const IBAN_FORM = /^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/;
/** ISO 9362 as ISO 20022 writes it (`BICFIDec2014Identifier`). */
const BIC_FORM = /^[A-Z0-9]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/;

/** ISO 13616: check digits 02 to 98, and the rearranged number is 1 modulo 97 (ISO 7064). */
function ibanOk(iban: string): boolean {
  if (!IBAN_FORM.test(iban)) return false;
  const check = Number(iban.slice(2, 4));
  if (check < 2 || check > 98) return false;
  let rest = 0;
  for (const char of iban.slice(4) + iban.slice(0, 4)) {
    const value = Number.parseInt(char, 36);
    rest = (rest * (value > 9 ? 100 : 10) + value) % 97;
  }
  return rest === 1;
}

/** `ocrOk` is the Luhn check of 2 to 25 digits: a giro number has the check digit of a reference. */
const ACCOUNT_OK: Record<InvoicingAccountKind, (account: string) => boolean> = {
  iban: ibanOk,
  bankgiro: (account) => /^[0-9]{7,8}$/.test(account) && ocrOk(account),
  plusgiro: (account) => /^[0-9]{2,8}$/.test(account) && ocrOk(account),
};

function checkedAccounts(value: unknown, issue: Issue): InvoicingAccount[] {
  if (!Array.isArray(value)) {
    issue('accounts', 'invalid_value');
    return [];
  }
  if (value.length > INVOICING_ACCOUNTS_MAX) {
    issue('accounts', 'too_many');
    return [];
  }
  return value.map((given: unknown, i) => {
    const { kind, account, bic } = isObject(given) ? given : {};
    const out: InvoicingAccount = {
      kind: kind as InvoicingAccountKind,
      account: compact(account),
    };
    const known = typeof kind === 'string' && Object.hasOwn(ACCOUNT_OK, kind);
    if (!known || !ACCOUNT_OK[out.kind](out.account)) issue(`accounts.${i}`, 'invalid_account');
    if (bic !== undefined && bic !== null && bic !== '') {
      out.bic = compact(bic);
      if (!BIC_FORM.test(out.bic)) issue(`accounts.${i}`, 'invalid_bic');
    }
    return out;
  });
}

/** `scheme:id` as stored, empty for none; null when it is no participant id. */
function checkedPeppolId(value: unknown): string | null {
  if (typeof value !== 'string' || unstorable(value)) return null;
  if (value.trim() === '') return '';
  const found = parseParticipantId(value);
  return found && `${found.scheme}:${found.id}`;
}

function checkedFooter(value: unknown, issue: Issue): LanguageMap {
  const out: Record<string, string> = {};
  if (!isObject(value)) {
    issue('footer', 'invalid_value');
    return out;
  }
  for (const [lang, text] of Object.entries(value)) {
    if (!LANGUAGE_PATTERN.test(lang) || typeof text !== 'string' || unstorable(text)) {
      issue('footer', 'invalid_value');
      return out;
    }
    if ([...text].length > INVOICING_FOOTER_MAX) issue(`footer.${lang}`, 'too_long');
    else if (text.trim() !== '') out[lang] = text;
  }
  return out;
}

/**
 * The members `patch` holds in their stored form; refusals go to `issue`. A member that is absent
 * or `undefined` is not sent. The page ids are checked for their form only.
 */
function checked(patch: InvoicingSettingsPatch, issue: Issue): InvoicingSettingsPatch {
  const out: InvoicingSettingsPatch = {};
  const { paymentTermsDays: days, ocr, peppolId } = patch;
  if (days !== undefined) {
    if (Number.isInteger(days) && days >= 0 && days <= INVOICING_TERMS_MAX) {
      // JSON has a `-0`; it is stored as 0, so it must compare as 0.
      out.paymentTermsDays = Math.abs(days);
    } else issue('paymentTermsDays', 'out_of_range');
  }
  if (patch.accounts !== undefined) out.accounts = checkedAccounts(patch.accounts, issue);
  if (ocr !== undefined) {
    if (typeof ocr === 'boolean') out.ocr = ocr;
    else issue('ocr', 'invalid_value');
  }
  if (peppolId !== undefined) {
    const id = checkedPeppolId(peppolId);
    if (id === null) issue('peppolId', 'invalid_peppol_id');
    else out.peppolId = id;
  }
  for (const key of ['printPageId', 'emailPageId'] as const) {
    const id = patch[key];
    if (id === undefined) continue;
    if (id === null) out[key] = null;
    else if (typeof id === 'string' && UUID.test(id)) out[key] = id.toLowerCase();
    else issue(key, 'unknown_page');
  }
  if (patch.footer !== undefined) out.footer = checkedFooter(patch.footer, issue);
  return out;
}

/** The ids of the live pages of the published configuration, those of its templates included. */
async function publishedPages(db: TenantDb): Promise<ReadonlySet<string>> {
  try {
    const { objects } = effectiveConfig(await loadConfigInput(db.tenantId));
    return new Set(objects.filter((o) => o.kind === 'page').map((o) => o.id));
  } catch (error) {
    if (error instanceof ConfigConflictError && error.reason === 'not_provisioned') {
      return new Set();
    }
    throw error;
  }
}

/** The stored form of `patch`, or a `ValidationError` with every refusal of it. */
async function judged(
  db: TenantDb,
  patch: InvoicingSettingsPatch,
): Promise<InvoicingSettingsPatch> {
  const issues: ValidationIssue[] = [];
  const issue: Issue = (path, code) => issues.push({ path: `patch.${path}`, code });
  const given = checked(patch, issue);
  const named = (['printPageId', 'emailPageId'] as const).filter((key) => given[key]);
  if (named.length > 0) {
    const pages = await publishedPages(db);
    for (const key of named) {
      if (!pages.has(given[key] as string)) issue(key, 'unknown_page');
    }
  }
  if (issues.length > 0) throw new ValidationError(issues);
  return given;
}

// ---------- the row ----------

const VALUES_SQL = `json_build_object(
    'legalEntityId', s.legal_entity_id::text,
    ${MEMBERS.map((key) => `'${key}', s.${COLUMNS[key][0]}`).join(', ')},
    'version', s.version,
    'updatedAt', to_char(s.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))`;

const unsaved = (legalEntityId: string): InvoicingSettings => ({
  legalEntityId,
  ...defaults(),
  version: 0,
  updatedAt: null,
});

/** The settings row locked for this transaction, or the defaults when there is none. */
async function lockedSettings(tx: TenantReadTx, entityId: string): Promise<InvoicingSettings> {
  const rows = await tx.query<{ settings: InvoicingSettings }>(
    `select ${VALUES_SQL} as settings from tenant.invoicing_settings s
      where s.tenant_id = $1::uuid and s.legal_entity_id = $2::uuid for update`,
    [tx.tenantId, entityId],
  );
  return rows[0]?.settings ?? unsaved(entityId);
}

/**
 * Writes the members `given` holds and answers the row: the first row of the entity while `first`,
 * else the next version. Null when another change made the first row meanwhile.
 */
async function writeSettings(
  tx: TenantWriteTx,
  entityId: string,
  given: InvoicingSettingsPatch,
  first: boolean,
  userId: string | null,
): Promise<InvoicingSettings | null> {
  const params: unknown[] = [tx.tenantId, entityId, userId];
  const columns = ['updated_by'];
  const values = ['$3::uuid'];
  for (const key of MEMBERS) {
    if (given[key] === undefined) continue;
    const [column, type] = COLUMNS[key];
    params.push(type === 'jsonb' ? JSON.stringify(given[key]) : given[key]);
    columns.push(column);
    values.push(`$${params.length}::${type}`);
  }
  const rows = await tx.query<{ settings: InvoicingSettings }>(
    first
      ? `insert into tenant.invoicing_settings as s
           (tenant_id, legal_entity_id, ${columns.join(', ')})
         values ($1::uuid, $2::uuid, ${values.join(', ')})
         on conflict (tenant_id, legal_entity_id) do nothing
         returning ${VALUES_SQL} as settings`
      : `update tenant.invoicing_settings s
            set ${columns.map((column, i) => `${column} = ${values[i]}`).join(', ')},
                version = s.version + 1, updated_at = now()
          where s.tenant_id = $1::uuid and s.legal_entity_id = $2::uuid
         returning ${VALUES_SQL} as settings`,
    params,
  );
  return rows[0]?.settings ?? null;
}

/** `[old, new]` of every member that differs. */
function changesOf(before: InvoicingSettings, after: InvoicingSettings): JsonObject {
  const changes: JsonObject = {};
  for (const key of MEMBERS) {
    if (!isDeepStrictEqual(before[key], after[key])) {
      changes[key] = [before[key], after[key]] as unknown as JsonObject[string];
    }
  }
  return changes;
}

/** Thrown from `validate` when the row already holds what is asked: nothing is written. */
class Unchanged extends Error {
  constructor(readonly settings: InvoicingSettings) {
    super('the settings already are as asked');
  }
}

// ---------- read and set ----------

/**
 * The settings of an entity, archived or not; the defaults at version 0 while it has no row. A
 * stored page that is no longer published is answered as it is. `MoneyEntityNotFound` for an id
 * the tenant does not hold.
 */
export async function invoicingSettingsOf(
  db: TenantDb,
  legalEntityId: string,
): Promise<InvoicingSettings> {
  if (typeof legalEntityId !== 'string' || !UUID.test(legalEntityId)) {
    throw new MoneyEntityNotFound();
  }
  const rows = await db.read((tx) =>
    tx.query<{ settings: InvoicingSettings | null }>(
      `select case when s.legal_entity_id is not null then ${VALUES_SQL} end as settings
         from tenant.legal_entities e
         left join tenant.invoicing_settings s
           on s.tenant_id = e.tenant_id and s.legal_entity_id = e.id
        where e.tenant_id = $1::uuid and e.id = $2::uuid`,
      [db.tenantId, legalEntityId],
    ),
  );
  if (!rows[0]) throw new MoneyEntityNotFound();
  return rows[0].settings ?? unsaved(legalEntityId.toLowerCase());
}

/**
 * `invoicing.settings.set`: writes the members of `patch` when `expectedVersion` is the stored
 * version (0 or left out while the entity has no row). A patch that changes nothing is answered
 * with the settings as they are, nothing written.
 */
export async function setInvoicingSettings(
  ctx: MoneyCallContext,
  input: { legalEntityId: string; expectedVersion?: number; patch: InvoicingSettingsPatch },
): Promise<InvoicingSettings> {
  // The stored form of the id: the audit row and the event name the entity as it is kept.
  const { id } = await getEntityFor(ctx, input.legalEntityId);
  const given = await judged(ctx.db, input.patch ?? {});
  let before = unsaved(id);
  try {
    return await commitChange<InvoicingSettings>(ctx.db, {
      actor: ctx.actor,
      action: 'invoicing.settings.set',
      object: { kind: 'invoicing_settings', id },
      authorize: async () => {},
      validate: async (tx) => {
        const [entity] = await tx.query<{ archived: boolean }>(
          `select archived_at is not null as archived from tenant.legal_entities
            where tenant_id = $1::uuid and id = $2::uuid for share`,
          [tx.tenantId, id],
        );
        if (!entity) throw new MoneyEntityNotFound();
        if (entity.archived) {
          throw new ValidationError([{ path: 'legalEntityId', code: 'archived' }]);
        }
        before = await lockedSettings(tx, id);
        // Without a row nothing was read that could be lost: only a named version is held to 0.
        const expected = input.expectedVersion ?? (before.version === 0 ? 0 : null);
        if (expected !== before.version) throw new InvoicingConflict('stale_version');
        if (MEMBERS.every((k) => given[k] === undefined || isDeepStrictEqual(given[k], before[k])))
          throw new Unchanged(before);
      },
      apply: async (tx) => {
        const first = before.version === 0;
        const after = await writeSettings(tx, id, given, first, ctx.actor.userId);
        if (!after) throw new InvoicingConflict('stale_version');
        return after;
      },
      audit: (after) => ({ changes: changesOf(before, after) }),
      events: () => [{ topic: 'invoicing.settings.changed', payload: { legalEntityId: id } }],
    });
  } catch (error) {
    if (error instanceof Unchanged) return error.settings;
    throw error;
  }
}
