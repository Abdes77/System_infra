// Runs a connector operation through the real gate (`createTestEgress` with `connect`) against a
// local HTTPS server: the URL keeps the connector's host and port 443, only the socket goes to
// the test server.
import type { JsonObject } from '@erp/config';
import type { EgressResponse } from '@erp/egress';
import {
  createTestEgress,
  startTestServer,
  type TestHandler,
  type TestServer,
} from '@erp/egress/testing';
import { type ConnectorDef, policyFor } from '../../src/connectors/index.ts';

export interface Harness {
  server: TestServer;
  /** Builds the request, derives the secrets and sends it through the gate. */
  run(
    def: ConnectorDef,
    settings: JsonObject,
    operation: string,
    input: JsonObject,
    secrets?: Record<string, string>,
  ): Promise<EgressResponse>;
}

export async function startHarness(hosts: string[], handler: TestHandler): Promise<Harness> {
  const server = await startTestServer(handler);
  const gate = createTestEgress({
    resolve: Object.fromEntries(hosts.map((h) => [h, ['127.0.0.1']])),
    allowAddresses: ['127.0.0.1'],
    connect: Object.fromEntries(hosts.map((h) => [h, { address: '127.0.0.1', port: server.port }])),
  });
  return {
    server,
    run(def, settings, operation, input, secrets = {}) {
      const op = def.operations.find((o) => o.key === operation);
      if (!op) throw new Error(`no operation ${operation}`);
      const { policy: extra, ...req } = op.build({ host: '', settings }, input);
      const all = { ...secrets, ...(def.deriveSecrets?.(secrets) ?? {}) };
      return gate.request({ ...req, secrets: all }, { ...policyFor(def, settings), ...extra });
    },
  };
}
