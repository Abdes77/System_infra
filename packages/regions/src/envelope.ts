// The envelope of one message between the control plane and a region (docs/design/part-31.md
// 2.21): `{ v: 1, id, from, to, kind, tenantId, issuedAt, body }`. The recipient and the time
// are inside the signed body, so neither can be changed without breaking the signature.
// `tenantId` is null for a region-wide message (design 2.29's `usage` batch spans tenants).
import { newId } from '@erp/db/id';
import { KEY_ID } from './keys.ts';
import { RegionMessageError } from './sign.ts';

export type RegionEnvelope<B = unknown> = {
  v: 1;
  id: string;
  from: string;
  to: string;
  kind: string;
  tenantId: string | null;
  issuedAt: string;
  body: B;
};

/** The keys of an envelope, in the order the signed body writes them. */
export const ENVELOPE_KEYS: readonly string[] = Object.freeze([
  'v',
  'id',
  'from',
  'to',
  'kind',
  'tenantId',
  'issuedAt',
  'body',
]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KIND = /^[a-z][a-z0-9_.-]{0,63}$/;
const ISSUED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const text = (value: unknown, pattern: RegExp): boolean =>
  typeof value === 'string' && pattern.test(value);

/** True when `value` is a UTC time written exactly as `Date#toISOString` writes it. */
function isIsoUtc(value: unknown): boolean {
  if (!text(value, ISSUED_AT)) return false;
  const ms = Date.parse(value as string);
  return Number.isFinite(ms) && new Date(ms).toISOString() === value;
}

/** The shape of design 2.21: exactly the eight own keys, each of its form; `body` present. */
export function isEnvelope(value: unknown): value is RegionEnvelope {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  const own = Reflect.ownKeys(value);
  if (own.length !== ENVELOPE_KEYS.length || !ENVELOPE_KEYS.every((k) => Object.hasOwn(value, k))) {
    return false;
  }
  const e = value as Record<string, unknown>;
  return (
    e.v === 1 &&
    text(e.id, UUID) &&
    text(e.from, KEY_ID) &&
    text(e.to, KEY_ID) &&
    text(e.kind, KIND) &&
    (e.tenantId === null || text(e.tenantId, UUID)) &&
    isIsoUtc(e.issuedAt) &&
    e.body !== undefined
  );
}

/** A new envelope with a fresh id, issued at `now`; a result of the wrong shape is `malformed`. */
export function createEnvelope<B>(
  input: { from: string; to: string; kind: string; tenantId: string | null; body: B },
  now: Date = new Date(),
): RegionEnvelope<B> {
  if (typeof input !== 'object' || input === null) throw new RegionMessageError('malformed');
  if (!(now instanceof Date) || !Number.isFinite(now.getTime()))
    throw new RegionMessageError('malformed');
  const envelope: RegionEnvelope<B> = {
    v: 1,
    id: newId(),
    from: input.from,
    to: input.to,
    kind: input.kind,
    tenantId: input.tenantId,
    issuedAt: now.toISOString(),
    body: input.body,
  };
  if (!isEnvelope(envelope)) throw new RegionMessageError('malformed');
  return envelope;
}
