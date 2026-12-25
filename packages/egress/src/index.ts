// @erp/egress: the one gate for outgoing calls a tenant's configuration can make
// (docs/design/part-08.md section 4.1). Server-only; Node built-ins only.
export {
  checkUrl,
  DEFAULT_PORTS,
  isPrivateName,
  MAX_REDIRECTS,
  MAX_TIMEOUT_MS,
  PRIVATE_NAME_SUFFIXES,
  validatePolicy,
} from './check.ts';
export { hostMatches, isHostName, normalizeHost, normalizePattern } from './hosts.ts';
export {
  type AddressClass,
  addressClass,
  addressFamily,
  canonicalIPv6,
  inSubnets,
  ipv6Groups,
  isPublicAddress,
} from './ranges.ts';
export { replacer } from './replace.ts';
export { egressFromEnv, redactSecrets } from './request.ts';
export {
  checkSocketHost,
  resolveSocketTarget,
  SOCKET_RESOLVE_TIMEOUT_MS,
  type SocketPolicy,
  type SocketTarget,
  type SocketTargetResolver,
  socketResolverFromEnv,
  validateSocketPolicy,
} from './socket.ts';
export {
  type CheckResult,
  type CheckSettings,
  type Egress,
  type EgressCallRecord,
  EgressError,
  type EgressErrorCode,
  type EgressMethod,
  type EgressPolicy,
  type EgressRequest,
  type EgressResponse,
} from './types.ts';
export { parseUrl } from './url.ts';
