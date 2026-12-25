// The way a channel whose row names a connection (`tenant.inbox_channels.connection_id`) reaches
// its provider (docs/design/part-36.md D7, D11; QINB.24; TINB2S04): the send job hands the adapter
// a `ConnectorTransport` as the channel's `credentials`, bound to `callConnector` with the
// connection, the source `inbox` and the tenant's feature keys. The adapter names an operation of
// its connector, the input and the part's idempotency key (`inbox.send:<message id>:<part>`); it
// never sees a token: the connection's secrets are opened by `callConnector` for the gate only,
// and the call is recorded in `tenant.connector_calls` like every other call to an outside system.
// A channel without a connection (email, the test channel) keeps its own sealed secrets.
import type { JsonObject } from '@erp/config';
import type { Actor, TenantDb } from '@erp/db';
import { type ConnectorCallResult, callConnector } from '../../connectors/call.ts';

/** Marks a transport made here, so an adapter never takes opened secrets for one. */
const BRAND: unique symbol = Symbol('inbox.connectorTransport');

export interface ConnectorTransport {
  readonly [BRAND]: true;
  /** The connection the calls go through (`tenant.inbox_channels.connection_id`). */
  readonly connectionId: string;
  /**
   * Calls `operation` of the connection's connector with `input`; `idempotencyKey` goes out as the
   * `idempotency-key` header. Answers `callConnector`'s result, with the error `detail` an
   * operation read and the bytes of a `raw` operation.
   */
  call(operation: string, input: JsonObject, idempotencyKey: string): Promise<ConnectorCallResult>;
}

export interface ConnectorTransportOptions {
  connectionId: string;
  /** The tenant's feature keys that are on (`callConnector` refuses a connector that is off). */
  features: readonly string[];
}

/** A transport bound to one connection of the tenant of `db`, calling as `actor`. */
export function connectorTransport(
  db: TenantDb,
  actor: Actor,
  options: ConnectorTransportOptions,
): ConnectorTransport {
  const { connectionId, features } = options;
  return {
    [BRAND]: true,
    connectionId,
    call: (operation, input, idempotencyKey) =>
      callConnector(db, actor, {
        connectionId,
        operation,
        input,
        source: 'inbox',
        idempotencyKey,
        features,
      }),
  };
}

/**
 * A transport for tests and other callers that call the connector some other way (the adapter
 * tests send through the gate without a database): `call` is used as given.
 */
export function connectorTransportFrom(
  connectionId: string,
  call: ConnectorTransport['call'],
): ConnectorTransport {
  return { [BRAND]: true, connectionId, call };
}

/** Whether `value` is a transport made by this module. */
export function isConnectorTransport(value: unknown): value is ConnectorTransport {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Partial<Record<typeof BRAND, unknown>>)[BRAND] === true
  );
}
