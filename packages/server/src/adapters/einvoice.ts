// The Peppol access-point adapter (autobuild/steps/T15VS04.md, design part 15, D18, D19 and 4.3):
// the only place that knows how a finished e-invoice (UBL the platform built) reaches a Peppol
// access point. Storecove is the first provider behind it; the fixture stands in locally, in tests
// and in the browser suites (no network). Nothing calls this adapter yet: track T15S sends through
// it (a `null` adapter means Peppol is unavailable there).
//
// `EINVOICE_SOURCE` is `storecove`, `fixture` or `off` (`null`). Unset or empty, it is `fixture` when
// `APP_ENV` is `development` or `test`, otherwise `null`: a hosted deployment never reports a
// made-up "delivered" for a real invoice (docs/DECISIONS.md, T15VS04). `STORECOVE_URL` is operator
// configuration, never tenant data; `STORECOVE_API_KEY` is a secret that lives only in the closure
// of the adapter and only ever leaves in the `authorization` header of a request to that URL. This
// file writes no log line, and no error it throws carries a header, a body or the key.
//
// Participant ids are `<scheme>:<id>` with a four-digit ISO 6523 scheme (`0007:5560360793`); any
// other shape is `invalid_participant` before any network call, in both sources.
//
// ---------- the fixture ----------
// State in this module (at most 10,000 entries per map, oldest dropped). `registerSender` gives
// `FIXREF-<legalEntityId>`. `lookup`: an id ending in `0` is unreachable, every other reachable for
// invoices and credit notes. `send`: a receiver ending in `9` is `receiver_rejected`; otherwise
// `FIXSEND-<n>` (n counts from 1 in the process). Idempotency is keyed on (providerRef,
// idempotencyKey): the same pair gives the same id, the same pair with another receiver or document
// type is `refused`, the same key under another providerRef is a new submission. `status` of a
// `FIXSEND-<n>` this process sent is `pending` on the first call and `delivered` (at the injected
// clock) from the second; a well-formed `FIXSEND-<n>` this process does not know (the API and the
// worker are separate processes) is `delivered`; any other id is `not_found`.
//
// ---------- Storecove, as built ----------
// Vendor check of 9 December 2026: Storecove's documentation site (www.storecove.com/docs, which
// redirects to app.storecove.com/docs) and its OpenAPI file (app.storecove.com/specifications/
// openapi.json) answered a sign-in page and 401 here. Read instead: the OpenAPI 2.0.1 file Storecove
// published in 2021 (copied in the npm package `storecove-client` 1.0.2, "generated from
// https://www.storecove.com/api/v2/openapi.json"), and the request shapes of the 2026 npm package
// `@n8n-dev/n8n-nodes-storecove` 1.0.1 (generated from a newer Storecove OpenAPI file). "Confirmed"
// below means it is in one of those files; "from memory" means it is not.
//
// Base URL `https://api.storecove.com/api/v2` (confirmed: host and base path of the OpenAPI file).
// Every call: headers `authorization: Bearer <key>`, `accept` and `content-type:
// application/json`, through `vendorRequest` (15 s, 1 MiB, no redirect followed).
//
// 1. registerSender, call 1: POST /legal_entities (confirmed). Request: `party_name`, `line1`,
//    `city`, `zip`, `country` (confirmed field names; Storecove requires all five, so a sender
//    without a full address is answered 422, `refused`). Answer read: `id`, an integer (from
//    memory: the 2021 schema names no `id` on LegalEntity) — `providerRef` is it as text.
//    VAT and registration numbers are not sent (Storecove keeps them as separate tax identifiers,
//    out of scope here).
//    Call 2: POST /legal_entities/{id}/peppol_identifiers (confirmed). Request: `superscheme`
//    `iso6523-actorid-upis`, `scheme` (the scheme table below), `identifier` (confirmed). Answer
//    read: a JSON object (nothing in it is used). If call 2 fails in any way: one DELETE
//    /legal_entities/{id} (confirmed path), its outcome ignored, then the error of call 2.
// 2. lookup: POST /discovery/receives (confirmed), once per document type, in order. Request:
//    `documentTypes` [`invoice`] or [`creditnote`] (confirmed values), `network` `peppol`,
//    `metaScheme` `iso6523-actorid-upis`, `scheme`, `identifier` (confirmed). Answer read: `code`,
//    `OK` or `NOK` (confirmed); `OK` adds the type. `reachable` is true when a type was added.
// 3. send: POST /document_submissions (confirmed). Request: `legalEntityId` (the providerRef as a
//    number), `idempotencyGuid` (confirmed: 36 characters; Storecove answers a repeated guid with
//    422, which is `refused`), `routing.eIdentifiers` [{ `scheme`, `id` }] and `routing.emails` []
//    (confirmed), `document.documentType` `invoice` for both invoices and credit notes (confirmed
//    enum, which has no credit note value), `document.rawDocumentData` { `document` (the UBL in
//    base64), `parse` false, `processId`, `documentTypeId` } (confirmed fields; whether Storecove
//    now takes `parse` false, which the 2021 file said it did not yet, is from memory). The
//    idempotencyGuid is a UUID-shaped SHA-256 of `providerRef + "\0" + idempotencyKey` (one shared
//    Storecove account serves every tenant, so the key alone could collide). Answer read: `guid`
//    (confirmed) — the providerId; a guid that holds the key is `bad_answer` (T15VS05 review).
// 4. status: GET /document_submissions/{guid}/evidence/sending (the path and the evidence types
//    `sending` and `clearing` are in the 2026 package; its answer is not: "Storecove status path
//    unconfirmed", docs/DECISIONS.md). Answer read, from the 2021 schema of the older
//    /invoice_submissions/{guid}/evidence: `status` (a string, values not published) and `actions`
//    [{ `transmission_result` (`unknown`, `accepted`, `rejected`, `send_error`, `internal_error`),
//    `transmission_datetime` }]. State mapping: `delivered` when `status` is one of `delivered`,
//    `transmitted`, `accepted`, `success`, `succeeded` or an action is `accepted` (`at` is that
//    action's time when it is a valid date); `failed` when `status` is one of `failed`, `rejected`,
//    `error`, `send_error`, `undeliverable` or the last action is `rejected` or `send_error`
//    (`detail` is that value); else `pending`. A 404 is `not_found`.
//
// Scheme table (ISO 6523 code to Storecove's scheme name). The names are the "Scheme ID" column of
// the Peppol participant identifier code list (confirmed there, v9.6); that Storecove uses exactly
// these names is from memory: 0007 SE:ORGNR, 0088 GLN, 0192 NO:ORG, 0208 BE:EN, 9955 SE:VAT (9955 is
// marked "removed" in the Peppol list). An unknown code is `invalid_participant` here (the fixture
// checks the shape only).
//
// Answers to errors: 401, 403 `unauthorized`; 429 `rate_limited`; 404 `not_found`; other 4xx
// `refused`; 5xx `unavailable`; a VendorHttpError's kind `timeout` → `timeout`, `network` →
// `unavailable`, `redirect` → `redirect_refused`, `too_large` → `too_large`; a 2xx body that is not
// the expected JSON `bad_answer`. A message carries the code, the HTTP status, the method and the
// path (no query) and at most the provider's error code when it matches `^[A-Za-z0-9_.-]{1,64}$`
// (never for a 401 or 403, and never a code that is or is part of the key: T15VS05).
//
// The key never reaches text (T15VS07): a `STORECOVE_URL` that holds it is `not_configured`, a
// legal entity id that holds it is `bad_answer` (before the identifier call puts it into a path),
// and `status` sends no id that holds it (`not_found`).

import { createHash } from 'node:crypto';
import { VendorHttpError, vendorRequest } from './vendor-http.js';

export interface SenderInput {
  tenantId: string;
  legalEntityId: string;
  name: string;
  country: string;
  vatNumber: string;
  registrationNumber: string;
  peppolId: string;
  address: { line1?: string; postalCode?: string; city?: string };
}

export type EInvoiceDocumentType = 'invoice' | 'credit_note';

export interface EInvoiceAdapter {
  provider: 'storecove' | 'fixture';
  registerSender(s: SenderInput): Promise<{ providerRef: string }>;
  lookup(
    participantId: string,
  ): Promise<{ reachable: boolean; documentTypes: EInvoiceDocumentType[] }>;
  send(m: {
    providerRef: string;
    receiverId: string;
    documentType: EInvoiceDocumentType;
    ubl: Uint8Array;
    idempotencyKey: string;
  }): Promise<{ providerId: string }>;
  status(
    providerId: string,
  ): Promise<{ state: 'pending' | 'delivered' | 'failed'; detail?: string; at?: string }>;
}

export type EInvoiceErrorCode =
  | 'not_configured'
  | 'invalid_participant'
  | 'unauthorized'
  | 'rate_limited'
  | 'refused'
  | 'not_found'
  | 'receiver_rejected'
  | 'unavailable'
  | 'timeout'
  | 'redirect_refused'
  | 'too_large'
  | 'bad_answer';

/** The codes T15S retries; every other code fails the delivery. */
const TRANSIENT: ReadonlySet<EInvoiceErrorCode> = new Set([
  'rate_limited',
  'unavailable',
  'timeout',
]);

/**
 * A failed e-invoice call. It carries a code from the closed list and a message built from the
 * code, the method and path of the call and the HTTP status; never a header, a body, the key or
 * an underlying error (no `cause`).
 */
export class EInvoiceError extends Error {
  readonly code: EInvoiceErrorCode;
  /** True exactly for `rate_limited`, `unavailable` and `timeout`. */
  readonly transient: boolean;

  constructor(code: EInvoiceErrorCode, message?: string) {
    super(message ? `einvoice: ${message} (${code})` : `einvoice: ${code}`);
    this.name = 'EInvoiceError';
    this.code = code;
    this.transient = TRANSIENT.has(code);
  }
}

export interface EInvoiceAdapterOptions {
  fetch?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
  maxBytes?: number;
}

export const STORECOVE_DEFAULT_URL = 'https://api.storecove.com/api/v2';
/** How long one call may take, reading the body included. */
export const EINVOICE_DEFAULT_TIMEOUT_MS = 15_000;
/** The largest response body accepted. */
export const EINVOICE_MAX_BYTES = 1024 * 1024;

const SOURCES = ['storecove', 'fixture', 'off'] as const;
type EInvoiceSource = (typeof SOURCES)[number];
/** The environments that run only on a developer's machine or in CI. */
const LOCAL_ENVS = new Set(['development', 'test']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]', '::1', 'localhost']);
const KEY_SHAPE = /^[\x21-\x7e]+$/;

function sourceOf(env: Record<string, string | undefined>): EInvoiceSource {
  const raw = (env.EINVOICE_SOURCE ?? '').trim();
  if (raw === '') {
    return LOCAL_ENVS.has((env.APP_ENV ?? '').trim().toLowerCase()) ? 'fixture' : 'off';
  }
  if ((SOURCES as readonly string[]).includes(raw)) return raw as EInvoiceSource;
  throw new Error(`einvoice: EINVOICE_SOURCE must be one of ${SOURCES.join(', ')}`);
}

/** The operator's STORECOVE_URL: https, or http only to a loopback host; no user info. */
function urlOf(env: Record<string, string | undefined>): URL {
  const raw = (env.STORECOVE_URL ?? '').trim() || STORECOVE_DEFAULT_URL;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new EInvoiceError('not_configured', 'STORECOVE_URL is not a valid URL');
  }
  if (url.username !== '' || url.password !== '') {
    throw new EInvoiceError('not_configured', 'STORECOVE_URL must not contain user info');
  }
  const loopbackHttp = url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
  if (url.protocol !== 'https:' && !loopbackHttp) {
    throw new EInvoiceError(
      'not_configured',
      'STORECOVE_URL must be https (http only for a loopback host)',
    );
  }
  url.search = '';
  url.hash = '';
  return url;
}

/**
 * True when `text`, as written or percent-decoded (each `%XX` of an ASCII byte on its own, so that
 * a malformed sequence elsewhere does not stop the decoding, and up to four rounds for a key
 * encoded more than once), holds the key. The key is printable ASCII (`KEY_SHAPE`).
 */
function holdsKey(text: string, key: string): boolean {
  let seen = text;
  for (let round = 0; round < 4; round += 1) {
    if (seen.includes(key)) return true;
    const next = seen.replace(/%([0-7][0-9A-Fa-f])/g, (_match, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
    if (next === seen) return false;
    seen = next;
  }
  return seen.includes(key);
}

/** The key, trimmed; `not_configured` naming the variable (never its value) when unusable. */
function keyOf(env: Record<string, string | undefined>): string {
  const key = (env.STORECOVE_API_KEY ?? '').trim();
  if (!KEY_SHAPE.test(key)) {
    throw new EInvoiceError('not_configured', 'STORECOVE_API_KEY is missing or not a usable key');
  }
  return key;
}

/**
 * The adapter EINVOICE_SOURCE chooses, or `null` when Peppol is off (explicitly, or unset outside
 * `development` and `test`).
 */
export function einvoiceAdapter(
  env: Record<string, string | undefined> = process.env,
  opts: EInvoiceAdapterOptions = {},
): EInvoiceAdapter | null {
  const source = sourceOf(env);
  if (source === 'off') return null;
  const now = opts.now ?? (() => new Date());
  if (source === 'fixture') return fixtureAdapter(now);
  const key = keyOf(env);
  const base = urlOf(env);
  if (holdsKey(env.STORECOVE_URL ?? '', key) || holdsKey(base.href, key)) {
    // Every message names the path of the call, so a key written into the URL would reach text.
    throw new EInvoiceError('not_configured', 'STORECOVE_URL must not contain STORECOVE_API_KEY');
  }
  const fetchFn: typeof fetch = opts.fetch ?? ((input, init) => fetch(input, init));
  const limits = {
    timeoutMs: opts.timeoutMs ?? EINVOICE_DEFAULT_TIMEOUT_MS,
    maxBytes: opts.maxBytes ?? EINVOICE_MAX_BYTES,
  };
  return storecoveAdapter(key, base, fetchFn, limits);
}

// ---------- input ----------

const PARTICIPANT = /^([0-9]{4}):([A-Za-z0-9][A-Za-z0-9._-]{0,63})$/;

function participant(value: unknown): { code: string; identifier: string } {
  const match = typeof value === 'string' ? PARTICIPANT.exec(value) : null;
  if (!match) {
    throw new EInvoiceError(
      'invalid_participant',
      'a participant id is <four-digit ISO 6523 scheme>:<identifier>',
    );
  }
  return { code: match[1] as string, identifier: match[2] as string };
}

const DOCUMENT_TYPES: readonly EInvoiceDocumentType[] = ['invoice', 'credit_note'];

function checkSend(m: {
  providerRef: unknown;
  documentType: unknown;
  ubl: unknown;
  idempotencyKey: unknown;
}): void {
  if (typeof m.providerRef !== 'string' || m.providerRef === '') {
    throw new EInvoiceError('refused', 'send needs a providerRef');
  }
  if (typeof m.idempotencyKey !== 'string' || m.idempotencyKey === '') {
    throw new EInvoiceError('refused', 'send needs an idempotency key');
  }
  if (!DOCUMENT_TYPES.includes(m.documentType as EInvoiceDocumentType)) {
    throw new EInvoiceError('refused', 'send needs documentType invoice or credit_note');
  }
  if (!(m.ubl instanceof Uint8Array) || m.ubl.byteLength === 0) {
    throw new EInvoiceError('refused', 'send needs the UBL document');
  }
}

// ---------- the fixture ----------

/** The most entries each fixture map keeps; the oldest is dropped first. */
const FIXTURE_LIMIT = 10_000;

interface FixtureSubmission {
  providerId: string;
  receiverId: string;
  documentType: EInvoiceDocumentType;
}

/** Process state of the fixture, shared by every fixture adapter of the process. */
const fixtureState = {
  sent: 0,
  /** (providerRef, idempotencyKey) → the submission. */
  submissions: new Map<string, FixtureSubmission>(),
  /** providerId → how many times its status was asked. */
  asked: new Map<string, number>(),
};

/** Tests only: clears the fixture's process state (the counter starts at 1 again). */
export function resetEInvoiceFixture(): void {
  fixtureState.sent = 0;
  fixtureState.submissions.clear();
  fixtureState.asked.clear();
}

function remember<K, V>(map: Map<K, V>, key: K, value: V): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > FIXTURE_LIMIT) {
    const oldest = map.keys().next();
    if (oldest.done) break;
    map.delete(oldest.value);
  }
}

const FIXSEND = /^FIXSEND-[1-9][0-9]*$/;

function fixtureAdapter(now: () => Date): EInvoiceAdapter {
  return {
    provider: 'fixture',
    registerSender: async (s) => {
      participant(s.peppolId);
      if (typeof s.legalEntityId !== 'string' || s.legalEntityId === '') {
        throw new EInvoiceError('refused', 'registerSender needs a legalEntityId');
      }
      return { providerRef: `FIXREF-${s.legalEntityId}` };
    },
    lookup: async (participantId) => {
      participant(participantId);
      if (participantId.endsWith('0')) return { reachable: false, documentTypes: [] };
      return { reachable: true, documentTypes: ['invoice', 'credit_note'] };
    },
    send: async (m) => {
      participant(m.receiverId);
      checkSend(m);
      // A JSON pair, so that no providerRef and key can be written to give another pair's text.
      const pair = JSON.stringify([m.providerRef, m.idempotencyKey]);
      const known = fixtureState.submissions.get(pair);
      if (known) {
        if (known.receiverId !== m.receiverId || known.documentType !== m.documentType) {
          throw new EInvoiceError(
            'refused',
            'the idempotency key was used for another receiver or document type',
          );
        }
        return { providerId: known.providerId };
      }
      if (m.receiverId.endsWith('9')) {
        throw new EInvoiceError('receiver_rejected', 'the fixture receiver rejects the document');
      }
      fixtureState.sent += 1;
      const providerId = `FIXSEND-${fixtureState.sent}`;
      remember(fixtureState.submissions, pair, {
        providerId,
        receiverId: m.receiverId,
        documentType: m.documentType,
      });
      remember(fixtureState.asked, providerId, 0);
      return { providerId };
    },
    status: async (providerId) => {
      if (typeof providerId !== 'string' || !FIXSEND.test(providerId)) {
        throw new EInvoiceError('not_found', 'no fixture submission has this id');
      }
      const asked = fixtureState.asked.get(providerId);
      if (asked === undefined) return { state: 'delivered', at: now().toISOString() };
      remember(fixtureState.asked, providerId, asked + 1);
      if (asked === 0) return { state: 'pending' };
      return { state: 'delivered', at: now().toISOString() };
    },
  };
}

// ---------- Storecove ----------

/** ISO 6523 code → Storecove's scheme name (see the header). */
const SCHEMES: Readonly<Record<string, string>> = {
  '0007': 'SE:ORGNR',
  '0088': 'GLN',
  '0192': 'NO:ORG',
  '0208': 'BE:EN',
  '9955': 'SE:VAT',
};
const SUPERSCHEME = 'iso6523-actorid-upis';

function storecoveParticipant(value: unknown): { scheme: string; identifier: string } {
  const { code, identifier } = participant(value);
  const scheme = SCHEMES[code];
  if (!scheme) {
    throw new EInvoiceError('invalid_participant', `ISO 6523 scheme ${code} is not supported`);
  }
  return { scheme, identifier };
}

const DISCOVERY_TYPES: Record<EInvoiceDocumentType, string> = {
  invoice: 'invoice',
  credit_note: 'creditnote',
};

/** Peppol BIS Billing 3.0 process and document type ids, for a raw document sent as is. */
const PEPPOL_PROCESS = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';
const PEPPOL_CUSTOMIZATION =
  'urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0';
const PEPPOL_DOCUMENT_TYPE_IDS: Record<EInvoiceDocumentType, string> = {
  invoice: `urn:oasis:names:specification:ubl:schema:xsd:Invoice-2::Invoice##${PEPPOL_CUSTOMIZATION}::2.1`,
  credit_note: `urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2::CreditNote##${PEPPOL_CUSTOMIZATION}::2.1`,
};

/** A Storecove legal entity id as text. */
const ENTITY_REF = /^[1-9][0-9]{0,15}$/;
/** True for a legal entity id as text that `Number()` turns into the same integer. */
const isEntityRef = (value: string): boolean =>
  ENTITY_REF.test(value) && Number.isSafeInteger(Number(value));
/** A Storecove submission guid (it is put into a path, so its shape is checked). */
const GUID = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/;
const PROVIDER_CODE = /^[A-Za-z0-9_.-]{1,64}$/;

/** A UUID-shaped (version 8, RFC 9562) SHA-256 of providerRef and the idempotency key. */
function storecoveIdempotencyGuid(providerRef: string, idempotencyKey: string): string {
  const hash = createHash('sha256').update(`${providerRef}\0${idempotencyKey}`, 'utf8').digest();
  const bytes = Uint8Array.from(hash.subarray(0, 16));
  bytes[6] = ((bytes[6] as number) & 0x0f) | 0x80;
  bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80;
  const hex = Buffer.from(bytes).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

type Limits = { timeoutMs: number; maxBytes: number };
type Method = 'GET' | 'POST' | 'DELETE';

function codeForStatus(status: number): EInvoiceErrorCode {
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 429) return 'rate_limited';
  if (status === 404) return 'not_found';
  if (status >= 500) return 'unavailable';
  return 'refused';
}

const KIND_CODES: Record<VendorHttpError['kind'], EInvoiceErrorCode> = {
  timeout: 'timeout',
  network: 'unavailable',
  redirect: 'redirect_refused',
  too_large: 'too_large',
};

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The provider's error code from an error body, only when it has the safe shape. */
function providerCode(text: string): string | undefined {
  const json = parseJson(text);
  const first = Array.isArray(json) ? json[0] : json;
  if (!isObject(first)) return undefined;
  for (const candidate of [first.code, first.error_code, first.source]) {
    if (typeof candidate === 'string' && PROVIDER_CODE.test(candidate)) return candidate;
  }
  return undefined;
}

/** True when either text holds the other (a provider code that is, or is part of, the key). */
function overlaps(code: string, key: string): boolean {
  return key.includes(code) || code.includes(key);
}

function storecoveAdapter(
  key: string,
  base: URL,
  fetchFn: typeof fetch,
  limits: Limits,
): EInvoiceAdapter {
  const basePath = base.pathname.replace(/\/+$/, '');

  /** One call; the parsed 2xx body, or an EInvoiceError. */
  async function call(method: Method, path: string, body?: unknown): Promise<unknown> {
    const url = new URL(base.href);
    url.pathname = `${basePath}${path}`;
    const where = `${method} ${url.pathname}`;
    let answer: Awaited<ReturnType<typeof vendorRequest>>;
    try {
      answer = await vendorRequest(
        fetchFn,
        url,
        {
          method,
          headers: {
            authorization: `Bearer ${key}`,
            accept: 'application/json',
            'content-type': 'application/json',
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
        limits,
      );
    } catch (error) {
      const code = error instanceof VendorHttpError ? KIND_CODES[error.kind] : 'unavailable';
      throw new EInvoiceError(code, where);
    }
    if (answer.status < 200 || answer.status >= 300) {
      const code = codeForStatus(answer.status);
      // A provider that echoes the credential must not get it into a message: the code of a
      // 401 or 403 is never shown, and any other code only when it holds no part of the key.
      const echoed = providerCode(answer.text);
      const vendor =
        code === 'unauthorized' || (echoed !== undefined && overlaps(echoed, key))
          ? undefined
          : echoed;
      throw new EInvoiceError(
        code,
        `HTTP ${answer.status} ${where}${vendor ? ` provider code ${vendor}` : ''}`,
      );
    }
    if (method === 'DELETE') return undefined;
    const json = parseJson(answer.text);
    if (json === undefined) {
      throw new EInvoiceError('bad_answer', `HTTP ${answer.status} ${where} is not JSON`);
    }
    return json;
  }

  const badAnswer = (method: Method, path: string, what: string) =>
    new EInvoiceError('bad_answer', `${method} ${basePath}${path} ${what}`);

  return {
    provider: 'storecove',
    registerSender: async (s) => {
      const { scheme, identifier } = storecoveParticipant(s.peppolId);
      const entity: Record<string, string> = { party_name: s.name, country: s.country };
      if (s.address?.line1) entity.line1 = s.address.line1;
      if (s.address?.city) entity.city = s.address.city;
      if (s.address?.postalCode) entity.zip = s.address.postalCode;
      const created = await call('POST', '/legal_entities', entity);
      const id = isObject(created) ? created.id : undefined;
      const ref =
        typeof id === 'number' && Number.isSafeInteger(id) && id > 0
          ? String(id)
          : typeof id === 'string' && isEntityRef(id)
            ? id
            : undefined;
      if (!ref) throw badAnswer('POST', '/legal_entities', 'has no legal entity id');
      // An id that holds the key (a digits-only key echoed) would reach the paths of the next
      // calls, their messages and the providerRef T15S stores: it is not used (T15VS07).
      if (ref.includes(key)) {
        throw badAnswer('POST', '/legal_entities', 'has a legal entity id holding the key');
      }
      const path = `/legal_entities/${ref}/peppol_identifiers`;
      try {
        const added = await call('POST', path, { superscheme: SUPERSCHEME, scheme, identifier });
        if (!isObject(added)) throw badAnswer('POST', path, 'is not a JSON object');
      } catch (error) {
        await call('DELETE', `/legal_entities/${ref}`).catch(() => undefined);
        throw error;
      }
      return { providerRef: ref };
    },
    lookup: async (participantId) => {
      const { scheme, identifier } = storecoveParticipant(participantId);
      const documentTypes: EInvoiceDocumentType[] = [];
      for (const type of DOCUMENT_TYPES) {
        const answer = await call('POST', '/discovery/receives', {
          documentTypes: [DISCOVERY_TYPES[type]],
          network: 'peppol',
          metaScheme: SUPERSCHEME,
          scheme,
          identifier,
        });
        const code = isObject(answer) ? answer.code : undefined;
        if (code === 'OK') documentTypes.push(type);
        else if (code !== 'NOK') throw badAnswer('POST', '/discovery/receives', 'has no code');
      }
      return { reachable: documentTypes.length > 0, documentTypes };
    },
    send: async (m) => {
      const { scheme, identifier } = storecoveParticipant(m.receiverId);
      checkSend(m);
      if (!isEntityRef(m.providerRef)) {
        throw new EInvoiceError('refused', 'the providerRef is not a Storecove legal entity id');
      }
      const answer = await call('POST', '/document_submissions', {
        legalEntityId: Number(m.providerRef),
        idempotencyGuid: storecoveIdempotencyGuid(m.providerRef, m.idempotencyKey),
        routing: { eIdentifiers: [{ scheme, id: identifier }], emails: [] },
        document: {
          documentType: 'invoice',
          rawDocumentData: {
            document: Buffer.from(m.ubl.buffer, m.ubl.byteOffset, m.ubl.byteLength).toString(
              'base64',
            ),
            parse: false,
            processId: PEPPOL_PROCESS,
            documentTypeId: PEPPOL_DOCUMENT_TYPE_IDS[m.documentType],
          },
        },
      });
      const guid = isObject(answer) ? answer.guid : undefined;
      if (typeof guid !== 'string' || !GUID.test(guid)) {
        throw badAnswer('POST', '/document_submissions', 'has no submission guid');
      }
      // A provider that echoes the credential as the guid must not get it into an answer (the
      // providerId is stored and shown): T15VS05 review.
      if (guid.includes(key)) {
        throw badAnswer('POST', '/document_submissions', 'has a submission guid holding the key');
      }
      return { providerId: guid };
    },
    status: async (providerId) => {
      // The id goes into the path and so into messages: one that holds the key is never sent.
      if (typeof providerId !== 'string' || !GUID.test(providerId) || providerId.includes(key)) {
        throw new EInvoiceError('not_found', 'the id is not a Storecove submission guid');
      }
      const path = `/document_submissions/${providerId}/evidence/sending`;
      const answer = await call('GET', path);
      if (!isObject(answer)) throw badAnswer('GET', path, 'is not a JSON object');
      const state = deliveryState(answer);
      if (!state) throw badAnswer('GET', path, 'has no status and no actions');
      return state;
    },
  };
}

const DELIVERED = new Set(['delivered', 'transmitted', 'accepted', 'success', 'succeeded']);
const FAILED = new Set(['failed', 'rejected', 'error', 'send_error', 'undeliverable']);
const FAILED_RESULTS = new Set(['rejected', 'send_error']);

/** The state of a submission from its evidence (see the header); undefined when unreadable. */
function deliveryState(
  o: Record<string, unknown>,
): { state: 'pending' | 'delivered' | 'failed'; detail?: string; at?: string } | undefined {
  const status = typeof o.status === 'string' ? o.status.trim().toLowerCase() : undefined;
  const actions = Array.isArray(o.actions) ? o.actions.filter(isObject) : undefined;
  if (status === undefined && actions === undefined) return undefined;
  const results = (actions ?? []).map((a) => ({
    result: typeof a.transmission_result === 'string' ? a.transmission_result.trim() : '',
    at: typeof a.transmission_datetime === 'string' ? a.transmission_datetime : undefined,
  }));
  const accepted = results.find((r) => r.result === 'accepted');
  if ((status !== undefined && DELIVERED.has(status)) || accepted) {
    const when = accepted?.at ? new Date(accepted.at) : undefined;
    return when && !Number.isNaN(when.getTime())
      ? { state: 'delivered', at: when.toISOString() }
      : { state: 'delivered' };
  }
  const last = results[results.length - 1];
  if (status !== undefined && FAILED.has(status)) return { state: 'failed', detail: status };
  if (last && FAILED_RESULTS.has(last.result)) return { state: 'failed', detail: last.result };
  return { state: 'pending' };
}
