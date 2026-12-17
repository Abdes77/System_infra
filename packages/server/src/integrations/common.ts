// Code every adapter shares (docs/design/part-37.md M2). Ported from the owner's repository
// (https://github.com/Abdes77/customer-support branch claude/autobuild, owner's own code, see
// THIRD_PARTY.md): `stringify` from `packages/integrations/src/connectors/common.ts`, and
// `failureOf` from the error half of `packages/integrations/src/http.ts` (`errorForStatus`),
// adapted to `ConnectorCallResult`: a failure is a code of `callConnector` and never a vendor's
// text. The exact-match rule of `upsertByEmailOrPhone` uses the platform's normalizers
// (`address-keys.ts`) in place of the source's `sameEmail` and `samePhone`.
import type { Json, JsonObject } from '@erp/config';
import { normalizeEmailKey, normalizePhoneKey } from '../address-keys.ts';
import type { ConnectorCallResult } from '../connectors/index.ts';
import { type AdapterConnection, IntegrationError, type PushPayload } from './adapter.ts';

type CallFailure = Extract<ConnectorCallResult, { ok: false }>;
type CallOutput = Record<string, Json>;

const PASSING_STATUS = /^http_(?:408|429|5\d\d)$/;

/**
 * The `IntegrationError` of a failed call. Passing (retried): a transient failure of the gate
 * (`timeout`, `connect_failed`, `dns_failed`), `http_408`, `http_429` and `http_5xx`, with the
 * answer's `retry-after` when it named one. Lasting: every refusal of `callConnector`
 * (`connection_missing`, `connection_disabled`, `connector_off`, `secrets_unavailable`,
 * `invalid_input`, `self_host`, a gate code) and every other `http_4xx`, with that code.
 */
export function failureOf(result: CallFailure): IntegrationError {
  const passing = result.transient || PASSING_STATUS.test(result.code);
  return new IntegrationError(result.code, {
    lasting: !passing,
    retryAfterSeconds: passing ? (result.retryAfterSeconds ?? null) : null,
  });
}

/** The output of a call that succeeded; a failure is thrown as `failureOf` gives it. */
export function outputOf(result: ConnectorCallResult): CallOutput {
  if (!result.ok) throw failureOf(result);
  return result.output;
}

/** The value of a mapped field as text, for vendors whose fields are all strings. */
export function stringify(value: string | number | boolean): string {
  return typeof value === 'string' ? value : String(value);
}

/**
 * A payload split for an object with a `parent`: the fields `<prefix>.<field>` go to the parent
 * without the prefix, every other field stays the object's own.
 */
export function splitPrefixed(
  payload: PushPayload,
  prefix: string,
): { own: PushPayload; parent: PushPayload } {
  const own: Record<string, string | number | boolean> = {};
  const parent: Record<string, string | number | boolean> = {};
  const head = `${prefix}.`;
  for (const [key, value] of Object.entries(payload)) {
    if (key.startsWith(head) && key.length > head.length) parent[key.slice(head.length)] = value;
    else own[key] = value;
  }
  return { own, parent };
}

/** One operation of the adapter's connector and its input. */
export interface OperationCall {
  operation: string;
  input: JsonObject;
}

/** A hit of a vendor search: its id and the addresses of the searched kind it holds. */
export interface SearchHit {
  id: string;
  /**
   * The emails (or phone numbers) the hit holds; null when the answer names none. A hit with
   * values is reused only when one of them is the searched address; one without values only when
   * the search itself matches exactly (`exactSearch`).
   */
  values: readonly string[] | null;
}

/** How one vendor object is found, created and updated, for `upsertByEmailOrPhone`. */
export interface EmailOrPhoneOps {
  /** The payload field that holds the email address. */
  emailField: string;
  /** The payload fields that hold a phone number; the first one present is searched. */
  phoneFields: readonly string[];
  /** True when the vendor's search matches the value exactly (a HubSpot `EQ` filter). */
  exactSearch: boolean;
  search(by: 'email' | 'phone', value: string): OperationCall;
  /** The hits of a search's output. */
  hits(output: CallOutput): SearchHit[];
  create(payload: PushPayload): OperationCall;
  update(externalId: string, payload: PushPayload): OperationCall;
  /** The id a create answered with; null when the answer holds none. */
  createdId(output: CallOutput): string | null;
}

const textOf = (payload: PushPayload, field: string): string | null => {
  const value = payload[field];
  if (value === undefined) return null;
  const text = stringify(value).trim();
  return text === '' ? null : text;
};

/** The comparable key of an address: normalized, or the trimmed text when it does not normalize. */
function keyOf(by: 'email' | 'phone', value: string): string {
  const normalized = by === 'email' ? normalizeEmailKey(value) : normalizePhoneKey(value);
  return normalized ?? value.trim();
}

function exactHit(
  ops: EmailOrPhoneOps,
  by: 'email' | 'phone',
  value: string,
  hits: SearchHit[],
): SearchHit | undefined {
  const wanted = keyOf(by, value);
  return hits.find((hit) =>
    hit.values === null
      ? ops.exactSearch
      : hit.values.some((v) => typeof v === 'string' && keyOf(by, v) === wanted),
  );
}

/**
 * Creates or updates the vendor object of a person found by email or phone. With `known` it
 * updates that id; when the vendor answers `http_404` for it (deleted there, or another account)
 * it goes on as if unknown. Else it searches by email, then by phone, and reuses (updates) a hit
 * only on an exact match of the address, else creates. Every failure is `failureOf`'s.
 */
export async function upsertByEmailOrPhone(
  conn: AdapterConnection,
  ops: EmailOrPhoneOps,
  payload: PushPayload,
  known?: { externalId: string },
): Promise<{ externalId: string; created: boolean }> {
  const update = async (externalId: string) => {
    const call = ops.update(externalId, payload);
    return conn.call(call.operation, call.input);
  };
  if (known !== undefined) {
    const result = await update(known.externalId);
    if (result.ok) return { externalId: known.externalId, created: false };
    if (result.code !== 'http_404') throw failureOf(result);
  }
  const searches: ['email' | 'phone', string][] = [];
  const email = textOf(payload, ops.emailField);
  if (email !== null) searches.push(['email', email]);
  const phone = ops.phoneFields.map((f) => textOf(payload, f)).find((v) => v !== null);
  if (phone !== undefined && phone !== null) searches.push(['phone', phone]);
  for (const [by, value] of searches) {
    const search = ops.search(by, value);
    const hit = exactHit(
      ops,
      by,
      value,
      ops.hits(outputOf(await conn.call(search.operation, search.input))),
    );
    if (hit !== undefined) {
      outputOf(await update(hit.id));
      return { externalId: hit.id, created: false };
    }
  }
  const create = ops.create(payload);
  const id = ops.createdId(outputOf(await conn.call(create.operation, create.input)));
  // The source treats an answer of the wrong shape as passing: usually a vendor's hiccup.
  if (id === null || id === '') throw new IntegrationError('invalid_answer', { lasting: false });
  return { externalId: id, created: true };
}
