// The receipt of a lead (Q41.1602, Q41.1623): what a person answered is kept only as a sealed box
// that opens for one tenant and one receipt. No error of this file holds a value of a lead.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import { canonicalJson } from '@erp/workflow';
import {
  openSecrets,
  type SecretBox,
  SecretsUnavailableError,
  sealSecrets,
} from '../../connectors/secret-box.ts';
import { isUuid } from '../../origins/store.ts';
import { isoColumn } from './time.ts';

export const MAX_FIELDS = 50;
export const MAX_NAME = 200;
export const MAX_VALUE = 2_000;

/** One answer: the question as the platform names it, and what the person wrote. */
export interface LeadField {
  name: string;
  value: string;
}

export interface OpenedLead {
  fields: LeadField[];
  /** A field was left out, or a name or a value was cut. */
  cut: boolean;
}

/** The box's one member: names of questions are data and never become members of an object. */
const MEMBER = 'lead';
const ownerOf = (receiptId: string): string => `ads_lead:${receiptId}`;

/** Every control character but line feed and tab: without them the words of two lines would join. */
const CONTROL = /(?![\n\t])\p{Cc}/gu;
/** Half a character, such as a cut emoji: the database refuses it, so the lead was never written. */
const HALF = /\p{Surrogate}/gu;

/** `text` without control and half characters, at most `max` characters (code points, as the database counts). */
function clean(text: string, max: number): { text: string; cut: boolean } {
  const kept = text.replace(/\r\n?/g, '\n').replace(CONTROL, '').replace(HALF, '\ufffd');
  if (kept.length <= max) return { text: kept, cut: false };
  // A character has at most two units, so what lies behind twice the limit is never kept.
  const characters = Array.from(kept.slice(0, 2 * max + 2));
  if (characters.length <= max) return { text: kept, cut: false };
  return { text: characters.slice(0, max).join(''), cut: true };
}

/**
 * Seals the answers of a lead for one tenant and one receipt, within the limits of Q41.1623.
 * `wasCut`: they come out of a box that said `cut`, so the new one says it too.
 * Throws `SecretsUnavailableError` without a sealing key.
 */
export function sealLead(
  tenantId: string,
  receiptId: string,
  fields: readonly LeadField[],
  wasCut = false,
): SecretBox {
  let cut = wasCut || fields.length > MAX_FIELDS;
  const kept = fields.slice(0, MAX_FIELDS).map((field) => {
    const name = clean(field.name, MAX_NAME);
    const value = clean(field.value, MAX_VALUE);
    cut ||= name.cut || value.cut;
    return { name: name.text, value: value.text };
  });
  return sealSecrets(tenantId, ownerOf(receiptId), {
    [MEMBER]: canonicalJson({ cut, fields: kept }),
  });
}

/** Opens a box of this tenant's receipt; any other box throws `SecretsUnavailableError`. */
export function openLead(tenantId: string, receiptId: string, box: SecretBox): OpenedLead {
  const text = openSecrets(tenantId, ownerOf(receiptId), box)[MEMBER];
  // Only `sealLead` makes boxes with this owner, so what opened is what it wrote.
  if (text === undefined) throw new SecretsUnavailableError('the box holds no lead');
  return JSON.parse(text) as OpenedLead;
}

export type LeadReceiptState =
  | 'new'
  | 'writing'
  | 'done'
  | 'waiting'
  | 'test'
  | 'refused'
  | 'expired';

/** What the platform says the lead came from, by its own ids. */
export interface LeadExternalIds {
  campaignId: string | null;
  adGroupId: string | null;
  adId: string | null;
}

/**
 * `code` as the columns for codes take it (`error_code`, `last_error`); null when it is none. The
 * wires write some of their classes in camel case (`notFound`).
 */
export function storableCode(code: string): string | null {
  const text = code.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
  return /^[a-z][a-z0-9_]{0,59}$/.test(text) ? text : null;
}

/**
 * A row of `tenant.ads_lead_receipts`; times are ISO text in UTC. Its `updated_at` decides who waits
 * for whom and for how long, so whoever leaves a receipt open sets it to the `now` it was given.
 */
export interface LeadReceipt {
  id: string;
  platform: string;
  /** The platform's id of the Page, or of the account. */
  scopeId: string;
  /** Our id of the account that read it first. */
  accountId: string;
  /** The platform's id of the form; '' when it could not be kept. */
  formId: string;
  externalLeadId: string;
  submissionKey: string;
  platformAt: string;
  seenAt: string;
  externalIds: LeadExternalIds;
  clickId: string | null;
  state: LeadReceiptState;
  waitReason: string | null;
  fieldsBox: SecretBox | null;
  leftBox: SecretBox | null;
  personKeys: string[] | null;
  typeId: string | null;
  recordId: string | null;
  commandId: string | null;
  matched: boolean | null;
  attempts: number;
  errorCode: string | null;
  doneAt: string | null;
}

const SELECT_RECEIPT = `select id, platform, scope_id as "scopeId", account_id as "accountId",
    form_id as "formId", external_lead_id as "externalLeadId", submission_key as "submissionKey",
    ${isoColumn('platform_at')} as "platformAt", ${isoColumn('seen_at')} as "seenAt",
    external_ids as "externalIds", click_id as "clickId", state, wait_reason as "waitReason",
    fields_box as "fieldsBox", left_box as "leftBox", person_keys as "personKeys",
    type_id as "typeId", record_id as "recordId", command_id as "commandId", matched, attempts,
    error_code as "errorCode", ${isoColumn('done_at')} as "doneAt"
  from tenant.ads_lead_receipts
  where tenant_id = $1::uuid and id = $2::uuid`;

async function oneReceipt(
  tx: TenantReadTx | TenantWriteTx,
  id: string,
  lock: '' | ' for update',
): Promise<LeadReceipt | null> {
  // The id can come from a job's payload: what is no id is not found, like another tenant's.
  if (!isUuid(id)) return null;
  const [row] = await tx.query<LeadReceipt & Record<string, unknown>>(SELECT_RECEIPT + lock, [
    tx.tenantId,
    id,
  ]);
  return row ?? null;
}

/** The tenant's receipt with this id; null for an unknown one, also for another tenant's. */
export function readReceipt(
  tx: TenantReadTx | TenantWriteTx,
  id: string,
): Promise<LeadReceipt | null> {
  return oneReceipt(tx, id, '');
}

/** As `readReceipt`, and keeps the row locked until the transaction ends. */
export function lockReceipt(tx: TenantWriteTx, id: string): Promise<LeadReceipt | null> {
  return oneReceipt(tx, id, ' for update');
}
