// What a protocol of company sign-on does (docs/design/part-12.md 2.16, step T12ES07b): send the
// browser to the identity provider, and turn the provider's answer into verified claims. Who the
// person is, their membership and their session are the same for every protocol (./identity.ts,
// ./membership.ts, ../routes/sso.ts).
import type { SsoConnection, SsoProtocolName } from './connections.ts';
import { oidcProtocol } from './oidc.ts';
import type { Assertion } from './replay.ts';
import { samlProtocol } from './saml.ts';

/** Where a sign-in runs. */
export interface SsoContext {
  tenantId: string;
  /** The origin of the tenant host the sign-in began on, `https://<host>`; the callbacks are there. */
  origin: string;
}

/** What `start` made and `finish` must see again; the browser keeps it, signed (./state.ts). */
export interface SsoFlowState {
  /** The opaque value the provider sends back beside its answer. */
  state: string;
  nonce?: string;
  codeVerifier?: string;
  /** SAML: the id of our request, which the answer must name. */
  requestId?: string;
}

/** What the identity provider says of the person, verified by the protocol. */
export interface SsoClaims {
  /** The provider's lasting id of the person. */
  subject: string;
  /** Empty when the provider gave none: `resolveIdentity` refuses it. */
  email: string;
  /**
   * Whether the answer proves that the address is the person's. Without it nobody new is made; a known
   * subject still signs in and an existing person confirms by the mailed code (./identity.ts).
   */
  emailProven: boolean;
  name?: string;
  groups?: string[];
  /** SAML: the assertion they come from; it signs in once (./replay.ts). */
  assertion?: Assertion;
}

export interface SsoProtocol {
  /** The provider's address the browser goes to. Throws `SsoRefused`. */
  start(connection: SsoConnection, ctx: SsoContext): Promise<{ url: string; state: SsoFlowState }>;
  /** The claims of the provider's answer (`input`: its query or form). Throws `SsoRefused`. */
  finish(
    connection: SsoConnection,
    input: URLSearchParams,
    state: SsoFlowState,
    ctx: SsoContext,
  ): Promise<SsoClaims>;
}

const PROTOCOLS: Record<SsoProtocolName, SsoProtocol> = {
  oidc: oidcProtocol,
  saml: samlProtocol,
};

/** The protocol of a connection. */
export const protocolOf = (connection: Pick<SsoConnection, 'protocol'>): SsoProtocol =>
  PROTOCOLS[connection.protocol];
