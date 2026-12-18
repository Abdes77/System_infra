// Registers the built-in connectors and re-exports the registry's reading side. This module is
// `@erp/server/connectors/registry` (server-admin lists the connector types from it), so it
// imports nothing of the secret box, the call, the store or the adapters.
import './http.ts';
import './slack.ts';
import './hubspot.ts';
import './gohighlevel.ts';
import './housecall-pro.ts';

export {
  type ConnectionView,
  type ConnectorDef,
  type ConnectorField,
  type ConnectorOperation,
  type ConnectorOutputField,
  connectorTypes,
  type DeclaredOutput,
  getConnector,
} from '../registry.ts';
