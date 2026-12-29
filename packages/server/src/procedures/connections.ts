// `connections`: a tenant's connections to outside systems (docs/design/part-08.md 4.2). The
// request path has checked the feature `connectors.core` and the grant `config.edit.workflows`
// (which `customize` implies) before a handler runs. Changes go through the store
// (../connectors/store.ts) and `commitChange`; a test call goes through `callConnector`, which
// calls the gate with no transaction open. No answer holds a secret value. `oauth.*` needs the
// feature `connectors.oauth` and the same grant; `oauth.start` answers only the vendor's URL
// (../connectors/oauth/start.ts) and `oauth.status` never a token.
import {
  ConnectionConflictError,
  ConnectionInputError,
  ConnectionNotFoundError,
  callConnector,
  connectorTypes,
  createConnection,
  getConnector,
  listCalls,
  listConnections,
  MAX_TESTS_PER_HOUR,
  mayCall,
  readConnection,
  readOAuthStatus,
  recentTestCount,
  recordTest,
  removeConnection,
  revokeTokens,
  shownHosts,
  startOAuthFlow,
  type TestOutcome,
  updateConnection,
} from '../connectors/index.ts';
import { takeHourlySlot } from '../limits/hourly-slots.ts';
import { tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';

registerShellEntries({
  key: 'connections',
  place: 'settings',
  labelKey: 'connectors:menu',
  icon: 'plug',
  opens: { route: '/settings/connections' },
  feature: 'connectors.core',
  right: 'config.edit.workflows',
  order: 90,
});

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** The contract's error for a refusal of the store; anything else is thrown as it is. */
function mapped(errors: unknown, error: unknown): unknown {
  const raise = errors as Raise;
  if (error instanceof ConnectionInputError) {
    return raise.VALIDATION?.({ data: { issues: error.issues } }) ?? error;
  }
  if (error instanceof ConnectionConflictError) {
    return raise.CONFLICT?.({ data: { reason: error.reason } }) ?? error;
  }
  if (error instanceof ConnectionNotFoundError) return raise.NOT_FOUND?.() ?? error;
  return error;
}

/** Runs a store call and answers its refusals with the contract's errors. */
async function guarded<T>(errors: unknown, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw mapped(errors, error);
  }
}

/** From when on a person is told that the vendor cannot be reached. */
const UNREACHABLE_AFTER_MS = 24 * 60 * 60_000;

export const connections = {
  types: impl.connections.types.handler(async ({ context }) => {
    const t = tenantContext(context);
    return {
      types: connectorTypes().map((def) => ({
        key: def.key,
        nameKey: def.nameKey,
        enabled: t.features.includes(def.feature),
        hosts: shownHosts(def),
        settings: def.settings.map((f) => ({ ...f })),
        secrets: def.secrets.map((s) => ({ name: s.name, labelKey: s.labelKey })),
        // What the app offers is what a workflow can call.
        operations: def.operations
          .filter((op) => mayCall(op, 'workflow'))
          .map((op) => ({
            key: op.key,
            labelKey: op.labelKey,
            input: op.input.map((f) => ({ ...f })),
            output:
              op.output === 'declared' ? ('declared' as const) : op.output.map((o) => ({ ...o })),
          })),
      })),
    };
  }),

  list: impl.connections.list.handler(async ({ context }) => {
    const t = tenantContext(context);
    return { items: await listConnections(t.db) };
  }),

  create: impl.connections.create.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    return guarded(errors, () => createConnection(t.db, t.actor, input, { features: t.features }));
  }),

  update: impl.connections.update.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    return guarded(errors, () => updateConnection(t.db, t.actor, input));
  }),

  remove: impl.connections.remove.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    // The vendor is asked first, with no transaction open, and never decides the removal.
    const revoke = await revokeTokens(t.db, input.id);
    await guarded(errors, () => removeConnection(t.db, t.actor, input.id, { revoke }));
    return { ok: true as const };
  }),

  test: impl.connections.test.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    return guarded(errors, async () => {
      const connection = await readConnection(t.db, input.id);
      if (connection === null) throw new ConnectionNotFoundError();
      const recorded = await recentTestCount(t.db, connection.id);
      // No await between the count and taking the slot.
      const slot = `${t.db.tenantId}:${connection.id}`;
      if (!takeHourlySlot(slot, recorded, MAX_TESTS_PER_HOUR)) {
        throw new ConnectionInputError([{ path: 'id', code: 'rate_limited' }]);
      }
      const def = getConnector(connection.connector);
      let outcome: TestOutcome;
      if (def?.test === undefined) {
        outcome = { ok: false, code: def === undefined ? 'connector_off' : 'no_test', ms: 0 };
      } else {
        const result = await callConnector(t.db, t.actor, {
          connectionId: connection.id,
          operation: def.test.operation,
          input: def.test.input,
          source: 'test',
          features: t.features,
        });
        const ms = Math.max(0, Math.round(result.ms));
        const status = result.status;
        if (status === undefined) {
          outcome = { ok: false, code: result.ok ? 'no_status' : result.code, ms };
        } else if (def.test.ok?.(status) ?? result.ok) {
          // A status the connector counts as success (http: any status below 500).
          outcome = { ok: true, status, ms };
        } else {
          outcome = { ok: false, status, code: result.ok ? `http_${status}` : result.code, ms };
        }
      }
      await recordTest(t.db, t.actor, connection.id, outcome);
      return outcome;
    });
  }),

  calls: impl.connections.calls.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    return guarded(errors, async () => {
      const page = await listCalls(t.db, input.id, {
        ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
        ...(input.limit === undefined ? {} : { limit: input.limit }),
      });
      if (page === null) throw new ConnectionNotFoundError();
      return page;
    });
  }),

  oauth: {
    start: impl.connections.oauth.start.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, () =>
        startOAuthFlow(t.db, t.actor, {
          userId: t.user.id,
          connectionId: input.connectionId,
          host: t.tenant.host,
          features: t.features,
        }),
      );
    }),

    status: impl.connections.oauth.status.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        const connection = await readConnection(t.db, input.connectionId);
        if (connection === null) throw new ConnectionNotFoundError();
        const flow = getConnector(connection.connector)?.oauth?.flow ?? null;
        const status = await readOAuthStatus(t.db, connection.id);
        // Not said of a connection that is off, nor beside a mark, which says what to do.
        const since = status?.refreshAwaySince ?? null;
        const away =
          connection.status === 'active' &&
          status?.refreshFailedAt === null &&
          since !== null &&
          Date.now() - since.getTime() >= UNREACHABLE_AFTER_MS
            ? since
            : null;
        const iso = (at: Date | null | undefined) => (at ? at.toISOString() : null);
        return {
          oauth: flow !== null,
          flow,
          connected: status?.connected ?? false,
          expiresAt: iso(status?.expiresAt),
          scopes: status === null ? [] : [...status.scopes],
          connectedAt: iso(status?.connectedAt),
          refreshedAt: iso(status?.refreshedAt),
          refreshFailedAt: iso(status?.refreshFailedAt),
          refreshFailedCode: status?.refreshFailedCode ?? null,
          unreachableSince: iso(away),
        };
      });
    }),
  },
};
