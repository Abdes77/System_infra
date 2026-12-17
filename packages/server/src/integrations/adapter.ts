// The one interface every vendor implements and the delivery job calls (docs/design/part-37.md M2
// and section 10; autobuild/SPEC.md Q37.70). An adapter is built on a platform connector: every
// vendor call is an operation of that connector, made with `callConnector` through the gate (no
// second HTTP path, no vendor SDK). An adapter describes the objects it can push and pushes one
// mapped payload; every failure is an `IntegrationError` whose code is short and safe: never a
// vendor's text, a value of the record or a secret.
import type { JsonObject } from '@erp/config';
import type { Actor, TenantDb } from '@erp/db';
import {
  type ConnectorCallResult,
  type ConnectorCallSource,
  callConnector,
  readConnection,
} from '../connectors/index.ts';

/** A field of a vendor object a mapping can target. */
export interface AdapterField {
  key: string;
  /** Catalog key (namespace `connectors`); the server never translates it. */
  labelKey: string;
  type: 'text' | 'email' | 'phone' | 'number' | 'money' | 'date' | 'dateTime' | 'boolean';
  required?: boolean;
}

/** A kind of vendor object an adapter pushes (a contact, a deal, a lead). */
export interface AdapterObject {
  key: string;
  labelKey: string;
  fields: AdapterField[];
  /** An anchored pattern (data, not code) of extra vendor field names a mapping may target. */
  customTargets?: string;
  /** How a first push finds an existing vendor object: by email or phone, or only by its id. */
  match: 'email_or_phone' | 'external_id';
  /**
   * The object this one needs first (a deal its contact): targets `<prefix>.<field>` belong to
   * the parent object and are validated against its fields; the adapter upserts the parent first.
   */
  parent?: { prefix: string; object: string };
  /**
   * The most vendor calls one push of the object makes, its parent's included; each operation's
   * `policy.timeoutMs` keeps `maxCalls × timeout ≤ 15 s`.
   */
  maxCalls: number;
}

/** A tenant's connection as an adapter sees it: its settings and its one way to call. */
export interface AdapterConnection {
  id: string;
  settings: JsonObject;
  /** `callConnector` with the connection, features, source and idempotency key bound. */
  call(operation: string, input: JsonObject): Promise<ConnectorCallResult>;
}

/** The mapped vendor fields of one push. */
export type PushPayload = Readonly<Record<string, string | number | boolean>>;

export interface IntegrationAdapter {
  key: string;
  /** The key of the platform connector (`defineConnector`) the adapter calls through. */
  connector: string;
  objects: AdapterObject[];
  /**
   * Creates or updates one vendor object. `known` is the vendor id an earlier push stored;
   * `recovering` is true when the journal row was claimed before (an earlier attempt may have
   * created the object without our hearing): only then may an adapter adopt an object it finds
   * by a recovery search, never on a first push. Throws `IntegrationError` for every failure.
   */
  push(
    conn: AdapterConnection,
    object: string,
    payload: PushPayload,
    idempotencyKey: string,
    known?: { externalId: string },
    options?: { recovering: boolean },
  ): Promise<{ externalId: string; created: boolean }>;
}

/**
 * A failed push. `lasting`: trying again will not help until something changes (a refusal, a
 * 4xx); else it is passing and is retried, after `retryAfterSeconds` when the vendor named it.
 */
export class IntegrationError extends Error {
  readonly code: string;
  readonly lasting: boolean;
  readonly retryAfterSeconds: number | null;

  constructor(
    code: string,
    options: { lasting: boolean; retryAfterSeconds?: number | null } = { lasting: true },
  ) {
    // The message carries the code only, so a log line can never hold a vendor's text.
    super(`integration push failed: ${code}`);
    this.name = 'IntegrationError';
    this.code = code;
    this.lasting = options.lasting;
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
  }
}

export interface AdapterConnectionInput {
  connectionId: string;
  /** The tenant's feature keys that are on. */
  features: readonly string[];
  /** `integrations` for the delivery job, `test` for `integrations.rules.test` (TINTS11). */
  source: Extract<ConnectorCallSource, 'integrations' | 'test'>;
  /** Sent with every call of this push as the `idempotency-key` header. */
  idempotencyKey: string;
}

/**
 * The one factory of an `AdapterConnection`: reads the connection's settings once (a read
 * transaction closed before any call) and binds `callConnector` to it. A missing connection is
 * the lasting `connection_missing`, the code `callConnector` gives for it.
 */
export async function adapterConnection(
  db: TenantDb,
  actor: Actor,
  input: AdapterConnectionInput,
): Promise<AdapterConnection> {
  const row = await readConnection(db, input.connectionId);
  if (row === null) throw new IntegrationError('connection_missing', { lasting: true });
  const { connectionId, features, source, idempotencyKey } = input;
  return {
    id: row.id,
    settings: row.settings,
    call: (operation, callInput) =>
      callConnector(db, actor, {
        connectionId,
        operation,
        input: callInput,
        source,
        features,
        idempotencyKey,
      }),
  };
}
