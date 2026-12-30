// Registers the built-in connectors and re-exports the registry's reading side. This module is
// `@erp/server/connectors/registry` (server-admin lists the connector types from it), so it
// imports nothing of the secret box, the call, the store or the adapters.
import './http.ts';
import './slack.ts';
import './calendly.ts';
import './whatsapp-cloud.ts';
import './meta-messaging.ts';
import './google-calendar.ts';
import './microsoft-calendar.ts';
import './pipedrive.ts';
import './airtable.ts';
import './monday.ts';
import './notion.ts';
import './jobber.ts';
import './google.ts';
import './google-ads.ts';
import './meta-ads.ts';
import './microsoft-ads.ts';
import './tiktok-ads.ts';
import './linkedin-ads.ts';
import './microsoft.ts';
import './meta-social.ts';
import './linkedin-social.ts';
import './google-social.ts';

export {
  type ConnectionView,
  type ConnectorDef,
  type ConnectorField,
  type ConnectorOperation,
  type ConnectorOutputField,
  connectorTypes,
  type DeclaredOutput,
  getConnector,
  shownHosts,
} from '../registry.ts';
