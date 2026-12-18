// The connectors of packages/server (docs/design/part-08.md 4.2), for code inside this package:
// the registry with the built-in connectors registered, the server's own connector texts and the
// secret box.
import './types/index.ts';

export {
  type ConnectorCallInput,
  type ConnectorCallResult,
  type ConnectorCallSource,
  callConnector,
  retryAfterSeconds,
} from './call.ts';
export * from './registry.ts';
export * from './secret-box.ts';
export {
  boxOwner,
  ConnectionConflictError,
  ConnectionInputError,
  type ConnectionIssue,
  ConnectionNotFoundError,
  type ConnectionRow,
  type ConnectionSummary,
  type ConnectorCallSummary,
  type CreateConnectionInput,
  createConnection,
  listCalls,
  listConnections,
  MAX_SECRET_LENGTH,
  MAX_TESTS_PER_HOUR,
  readConnection,
  recentTestCount,
  recordTest,
  removeConnection,
  type TestOutcome,
  type UpdateConnectionInput,
  updateConnection,
} from './store.ts';
export { connectorText } from './text.ts';
export {
  GHL_API_VERSION,
  GHL_CUSTOM_PREFIX,
  GHL_CUSTOM_TARGET,
  GHL_OPPORTUNITY_STATUSES,
  GHL_STANDARD_FIELDS,
  GOHIGHLEVEL_HOST,
  GOHIGHLEVEL_TIMEOUT_MS,
  gohighlevel,
} from './types/gohighlevel.ts';
export {
  HOUSECALL_ADDRESS_FIELDS,
  HOUSECALL_CUSTOMER_FIELDS,
  HOUSECALL_PRO_HOST,
  HOUSECALL_PRO_TIMEOUT_MS,
  housecallPro,
} from './types/housecall-pro.ts';
export {
  buildUrl,
  convertOutput,
  HTTP_AUTH,
  HTTP_METHODS,
  http,
  insideBase,
  readDeclared,
  readPointer,
} from './types/http.ts';
export { HUBSPOT_HOST, HUBSPOT_PROPERTY, HUBSPOT_TIMEOUT_MS, hubspot } from './types/hubspot.ts';
export { isSlackWebhookPath, SLACK_HOST, slack } from './types/slack.ts';
