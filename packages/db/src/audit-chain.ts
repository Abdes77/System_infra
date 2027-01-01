// The hashes of the audit log's chain (docs/design/part-12-t12i.md section 2, track T12I): pure
// functions over the texts PostgreSQL made of a row (`auditRowsAfter`, `auditRowsByIds` and
// `auditLineText` of logs.ts), so that one row has one hash whether it was read from
// `audit_log_v2`, from `audit_log` or from a line of an archive file. This file is the only
// writing of the rule: the steps that extend, redact and verify the chain make no hash of their
// own, and the bytes below never change under the same version number.
import { createHash, randomBytes } from 'node:crypto';

/**
 * One audit row as the texts PostgreSQL made of its columns; no value passed through a JavaScript
 * number or `Date`. The columns the tables declare `not null` are never null here.
 */
export interface AuditRowText {
  /** Lower-case text of the UUID. */
  id: string;
  /** UTC with six digits: `2026-03-01T09:30:00.120000Z`; a year before 1 ends in ` BC`. */
  at: string;
  actorUserId: string | null;
  actorStaffId: string | null;
  action: string;
  objectKind: string;
  objectId: string;
  requestId: string | null;
  /**
   * `detail::text` of the `jsonb`. The readers give a missing detail as the text `null`, the text
   * of the JSON value null: an archive line cannot tell the two apart.
   */
  detail: string | null;
}

/** `entry`: the row as it was first chained; `redaction`: the row as a redaction left it. */
export type AuditChainKind = 'entry' | 'redaction';

/** What one link of the chain is made of; an entry has neither redaction id nor walk id. */
export interface AuditChainLink {
  /** The `hash` of the link before, or `FIRST_PREV`. */
  prev: Uint8Array;
  /** The place in the chain; a number only while it is a safe integer. */
  seq: bigint | number;
  kind: AuditChainKind;
  auditId: string;
  redactionId: string | null;
  walkId: string | null;
  /** `metaHash` of the row. */
  meta: Uint8Array;
  /** `detailHash` of the row's detail. */
  detail: Uint8Array;
}

/** The first byte of everything hashed here: the version of the rule. */
const RULE = Buffer.from([1]);
const HASH_BYTES = 32;
const SEQ_MAX = 2n ** 63n - 1n;
const NULL_PART = Buffer.alloc(5);

/** The `prev` of the first link: 32 zero bytes. */
export const FIRST_PREV: Buffer = Buffer.alloc(HASH_BYTES);

/**
 * SHA-256 of the version byte and the parts, each as one byte (0 for null, 1 for a value), its
 * length as 4 bytes big-endian (0 for null) and its bytes: no two lists of parts give the same bytes.
 */
function hashOf(parts: readonly (Uint8Array | null)[]): Buffer {
  const hash = createHash('sha256').update(RULE);
  for (const part of parts) {
    if (part === null) {
      hash.update(NULL_PART);
      continue;
    }
    const head = Buffer.alloc(5);
    head.writeUInt8(1, 0);
    head.writeUInt32BE(part.byteLength, 1);
    hash.update(head).update(part);
  }
  return hash.digest();
}

const text = (value: string | null): Buffer | null =>
  value === null ? null : Buffer.from(value, 'utf8');
/** An id is hashed as its lower-case text. Like `text`, it throws on undefined: that is no null. */
const idText = (value: string | null): Buffer | null =>
  value === null ? null : text(value.toLowerCase());

function bytes32(value: Uint8Array, what: string): Uint8Array {
  if (!(value instanceof Uint8Array) || value.byteLength !== HASH_BYTES) {
    throw new TypeError(`${what} must be ${HASH_BYTES} bytes`);
  }
  return value;
}

/** Everything of the row but its detail: id, at, both actors, action, object kind and id, request id. */
export function metaHash(row: AuditRowText): Buffer {
  return hashOf([
    idText(row.id),
    text(row.at),
    idText(row.actorUserId),
    idText(row.actorStaffId),
    text(row.action),
    text(row.objectKind),
    text(row.objectId),
    text(row.requestId),
  ]);
}

/** A new salt of one link: 32 random bytes. */
export function newSalt(): Buffer {
  return randomBytes(HASH_BYTES);
}

/**
 * The hash of a row's detail under the salt of its link. Once the salt is deleted it cannot be
 * tried against guesses of the detail. A missing detail is the JSON value null.
 */
export function detailHash(salt: Uint8Array, detail: string | null): Buffer {
  return hashOf([bytes32(salt, 'detailHash: the salt'), text(detail ?? 'null')]);
}

/** The `hash` of one link. The salt is no part of it, so it can go without breaking the chain. */
export function chainHash(link: AuditChainLink): Buffer {
  if (typeof link.seq === 'number' && !Number.isSafeInteger(link.seq)) {
    throw new RangeError('chainHash: seq must be a whole number');
  }
  const place = BigInt(link.seq);
  if (place < 0n || place > SEQ_MAX) throw new RangeError('chainHash: seq is out of range');
  const seq = Buffer.alloc(8);
  seq.writeBigInt64BE(place);
  return hashOf([
    bytes32(link.prev, 'chainHash: prev'),
    seq,
    text(link.kind),
    idText(link.auditId),
    idText(link.redactionId),
    idText(link.walkId),
    bytes32(link.meta, 'chainHash: meta'),
    bytes32(link.detail, 'chainHash: detail'),
  ]);
}
