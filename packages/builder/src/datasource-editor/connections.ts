// The connections of the workspace and the connector types, for the choice of a connection, its
// operation and its inputs. Asked only where there are some to ask for: a staff template has no
// connections client, and a workspace without `connectors.core` no connections.
import { useCallback, useEffect, useState } from 'react';
import type { BuilderApi } from '../source.ts';
import { CONNECTORS_FEATURE, type Connection, type ConnectorType } from './model.ts';

export type ConnectionsState =
  /** Nothing to choose from: no client (`template`) or no feature (`feature`); no call is made. */
  | { status: 'off'; why: 'template' | 'feature' }
  | { status: 'loading' }
  | { status: 'failed'; retrying: boolean }
  | { status: 'ready'; items: Connection[]; types: ConnectorType[] };

export function useConnections(
  api: BuilderApi,
  features: readonly string[],
): { connections: ConnectionsState; retry(): void } {
  const client = api.connections !== undefined;
  const on = features.includes(CONNECTORS_FEATURE);
  const [loaded, setLoaded] = useState<ConnectionsState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  // A changed `attempt` asks again
  useEffect(() => {
    const { connections } = api;
    if (!on || !connections) return;
    let current = true;
    Promise.all([connections.list(), connections.types()]).then(
      ([{ items }, { types }]) => {
        if (current) setLoaded({ status: 'ready', items, types });
      },
      () => {
        if (current) setLoaded({ status: 'failed', retrying: false });
      },
    );
    return () => {
      current = false;
    };
  }, [api, on, attempt]);

  const retry = useCallback(() => {
    setLoaded({ status: 'failed', retrying: true });
    setAttempt((n) => n + 1);
  }, []);

  if (!client) return { connections: { status: 'off', why: 'template' }, retry };
  if (!on) return { connections: { status: 'off', why: 'feature' }, retry };
  return { connections: loaded, retry };
}
