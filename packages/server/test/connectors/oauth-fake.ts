// A fake OAuth 2 vendor for every OAuth test (TOAUS02 onwards), on `startTestServer` and
// `createTestEgress` of `@erp/egress/testing` as `support.ts` does: the vendor's fixed host on
// port 443 reaches the local test server through `connect`, every check of the gate stays the
// production code. The checks here are written independently of the flow code (its own SHA-256,
// its own Basic decoding), so a mistake there fails here.
//
// `/authorize` is never called: the test plays the browser and asks `issueCode(challenge)`.
// `/token` checks the client's proof, the code once, `S256(verifier) = challenge` and the
// redirect URI; it rotates refresh tokens (the old one dies) unless `mode.rotate` is false.
// `/revoke` (RFC 7009) kills the token named; `/api/me` needs the current access token.
import { createHash, randomBytes } from 'node:crypto';
import type { Egress } from '@erp/egress';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestReply,
  type TestServer,
} from '@erp/egress/testing';
import { vi } from 'vitest';
import {
  type ConnectorDef,
  type ConnectorOAuth,
  defineConnector,
  getConnector,
} from '../../src/connectors/index.ts';

export interface FakeVendorOptions {
  host: string;
  /** How the client must prove itself; default 'basic'. */
  clientAuth?: 'basic' | 'body';
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
  /**
   * Answers the paths this fake does not know (a vendor's data behind its sign-in); without it they
   * are 404. It checks the access token itself, against `live.access`.
   */
  other?: (req: RecordedRequest) => TestReply | Promise<TestReply>;
  /** More hosts of the vendor that reach the same server; default none. */
  hosts?: readonly string[];
  /** Where the token endpoint answers: only on this host and path. Default `/token` on any host. */
  tokenUrl?: string;
  /** Where the revoke endpoint answers. Default `/revoke` on any host. */
  revokeUrl?: string;
  /** false: the vendor knows no PKCE and refuses a request that has a verifier. Default true. */
  pkce?: boolean;
  /** false: the vendor gives no refresh token for a code. Default true. */
  refreshTokens?: boolean;
  /** The vendor's own token endpoint, in place of the form one. Default none. */
  tokenEndpoint?: (req: RecordedRequest, vendor: OwnTokenEndpoint) => TestReply;
}

/** What a vendor's own token endpoint needs of the fake vendor. */
export interface OwnTokenEndpoint {
  clientId: string;
  clientSecret: string;
  /** Spends a code: `good` once, then `used`; a code never issued is `unknown`. */
  takeCode(code: string): 'good' | 'used' | 'unknown';
  /** A new access token, alive from now on. */
  issueAccess(): string;
}

/** Switches of the token endpoint; change them between calls. */
export interface FakeVendorMode {
  /** Answer every token request with this error (and its description text). */
  error: { status: number; error: string; description?: string } | null;
  /** `expires_in` of the answers; null leaves it out. */
  expiresIn: number | null;
  /** false: a refresh answers the same refresh token, which stays alive. */
  rotate: boolean;
  /** `token_type` of the answers; null leaves it out. */
  tokenType: string | null;
  /** Scopes the answers name; null leaves `scope` out. */
  scope: string | null;
}

export interface FakeVendor {
  host: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  server: TestServer;
  /** The real gate, whose sockets for `host` go to the test server. */
  gate: Egress;
  mode: FakeVendorMode;
  /** The requests the vendor received, oldest first. */
  readonly requests: RecordedRequest[];
  /** What the browser would bring back from `/authorize`: a code bound to the challenge. */
  issueCode(challenge: string, redirectUri?: string): string;
  /** The tokens alive now. */
  readonly live: { access: ReadonlySet<string>; refresh: ReadonlySet<string> };
  /** Sets the client id and secret in the variables a connector names (`vi.stubEnv`). */
  stubClientEnv(def: ConnectorDef): void;
  /** Forgets codes, tokens, requests and switches. */
  reset(): void;
  close(): Promise<void>;
}

const DEFAULT_MODE: FakeVendorMode = {
  error: null,
  expiresIn: 3600,
  rotate: true,
  tokenType: 'Bearer',
  scope: null,
};

const json = (status: number, body: unknown): TestReply => ({
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body: JSON.stringify(body),
});

const token = (prefix: string): string => `${prefix}-${randomBytes(24).toString('base64url')}`;

/** RFC 6749 appendix B decoding of one form value. */
const formDecode = (text: string): string | null => {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return null;
  }
};

export async function startFakeVendor(opts: FakeVendorOptions): Promise<FakeVendor> {
  const clientAuth = opts.clientAuth ?? 'basic';
  const clientId = opts.clientId ?? 'fake-client-id';
  const clientSecret = opts.clientSecret ?? `fake-client-secret-${randomBytes(12).toString('hex')}`;
  const redirectUri = opts.redirectUri ?? 'https://app.example.com/api/connections/oauth/callback';
  const codes = new Map<string, { challenge: string; redirectUri: string }>();
  const access = new Set<string>();
  const refresh = new Set<string>();
  /** The codes a vendor's own token endpoint took. */
  const spent = new Set<string>();
  const mode: FakeVendorMode = { ...DEFAULT_MODE };

  /** The client's proof in the form the vendor was set up for, and only in that form. */
  const clientProven = (req: RecordedRequest, form: URLSearchParams): boolean => {
    const header = req.headers.authorization;
    if (clientAuth === 'body') {
      return (
        header === undefined &&
        form.get('client_id') === clientId &&
        form.get('client_secret') === clientSecret
      );
    }
    if (form.has('client_secret') || header === undefined) return false;
    const m = /^Basic ([A-Za-z0-9+/=]+)$/.exec(header);
    if (!m?.[1]) return false;
    const decoded = Buffer.from(m[1], 'base64').toString('utf8');
    const colon = decoded.indexOf(':');
    if (colon < 0) return false;
    return (
      formDecode(decoded.slice(0, colon)) === clientId &&
      formDecode(decoded.slice(colon + 1)) === clientSecret
    );
  };

  const issueTokens = (withRefresh: boolean, keepRefresh?: string): TestReply => {
    const accessToken = token('at');
    access.add(accessToken);
    const answer: Record<string, unknown> = { access_token: accessToken };
    if (mode.tokenType !== null) answer.token_type = mode.tokenType;
    if (mode.expiresIn !== null) answer.expires_in = mode.expiresIn;
    if (mode.scope !== null) answer.scope = mode.scope;
    if (withRefresh) {
      const refreshToken = keepRefresh ?? token('rt');
      refresh.add(refreshToken);
      answer.refresh_token = refreshToken;
    }
    return json(200, answer);
  };

  const tokenEndpoint = (req: RecordedRequest): TestReply => {
    if (req.method !== 'POST') return json(405, { error: 'invalid_request' });
    if (!(req.headers['content-type'] ?? '').startsWith('application/x-www-form-urlencoded')) {
      return json(400, { error: 'invalid_request' });
    }
    const form = new URLSearchParams(req.body);
    if (!clientProven(req, form)) {
      return json(401, { error: 'invalid_client', error_description: 'client proof refused' });
    }
    if (mode.error !== null) {
      return json(mode.error.status, {
        error: mode.error.error,
        ...(mode.error.description !== undefined
          ? { error_description: mode.error.description }
          : {}),
      });
    }
    switch (form.get('grant_type')) {
      case 'authorization_code': {
        const code = form.get('code') ?? '';
        const issued = codes.get(code);
        // A code is good once, whatever happens next.
        codes.delete(code);
        if (issued === undefined) return json(400, { error: 'invalid_grant' });
        if (opts.pkce === false) {
          if (form.has('code_verifier')) return json(400, { error: 'invalid_request' });
        } else {
          const verifier = form.get('code_verifier') ?? '';
          const s256 = createHash('sha256').update(verifier).digest('base64url');
          if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier) || s256 !== issued.challenge) {
            return json(400, { error: 'invalid_grant', error_description: 'PKCE mismatch' });
          }
        }
        if (form.get('redirect_uri') !== issued.redirectUri) {
          return json(400, { error: 'invalid_grant', error_description: 'redirect mismatch' });
        }
        return issueTokens(opts.refreshTokens !== false);
      }
      case 'refresh_token': {
        const old = form.get('refresh_token') ?? '';
        if (!refresh.has(old)) return json(400, { error: 'invalid_grant' });
        if (mode.rotate) {
          refresh.delete(old);
          return issueTokens(true);
        }
        return issueTokens(true, old);
      }
      case 'client_credentials':
        return issueTokens(false);
      default:
        return json(400, { error: 'unsupported_grant_type' });
    }
  };

  const own: OwnTokenEndpoint = {
    clientId,
    clientSecret,
    takeCode(code) {
      if (spent.has(code)) return 'used';
      if (!codes.delete(code)) return 'unknown';
      spent.add(code);
      return 'good';
    },
    issueAccess() {
      const accessToken = token('at');
      access.add(accessToken);
      return accessToken;
    },
  };

  const revokeEndpoint = (req: RecordedRequest): TestReply => {
    if (req.method !== 'POST') return json(405, { error: 'invalid_request' });
    const form = new URLSearchParams(req.body);
    if (!clientProven(req, form)) return json(401, { error: 'invalid_client' });
    const named = form.get('token') ?? '';
    access.delete(named);
    refresh.delete(named);
    // RFC 7009 2.2: 200 also for a token that was not valid.
    return { status: 200, body: '' };
  };

  const meEndpoint = (req: RecordedRequest): TestReply => {
    const m = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
    if (!m?.[1] || !access.has(m[1])) return json(401, { error: 'invalid_token' });
    return json(200, { id: 'fake-user-1', name: 'Fake User' });
  };

  /** Whether a request came to an endpoint: its own host and path, or the default path. */
  const isAt = (req: RecordedRequest, url: string | undefined, path: string): boolean => {
    if (url === undefined) return req.path === path;
    const own = new URL(url);
    return req.path === own.pathname && req.headers.host === own.host;
  };

  const server = await startTestServer((req) => {
    if (isAt(req, opts.tokenUrl, '/token')) {
      return opts.tokenEndpoint?.(req, own) ?? tokenEndpoint(req);
    }
    if (isAt(req, opts.revokeUrl, '/revoke')) return revokeEndpoint(req);
    if (req.path === '/api/me') return meEndpoint(req);
    return opts.other?.(req) ?? json(404, { error: 'not_found' });
  });
  const hosts = [opts.host, ...(opts.hosts ?? [])];
  const gate = createTestEgress({
    resolve: Object.fromEntries(hosts.map((host) => [host, ['127.0.0.1']])),
    allowAddresses: ['127.0.0.1'],
    connect: Object.fromEntries(
      hosts.map((host) => [host, { address: '127.0.0.1', port: server.port }]),
    ),
  });

  return {
    host: opts.host,
    clientId,
    clientSecret,
    redirectUri,
    server,
    gate,
    mode,
    get requests() {
      return server.requests;
    },
    issueCode(challenge, uri = redirectUri) {
      const code = token('code');
      codes.set(code, { challenge, redirectUri: uri });
      return code;
    },
    live: { access, refresh },
    stubClientEnv(def) {
      const o = def.oauth as ConnectorOAuth;
      vi.stubEnv(o.clientIdEnv, clientId);
      vi.stubEnv(o.clientSecretEnv, clientSecret);
    },
    reset() {
      codes.clear();
      spent.clear();
      access.clear();
      refresh.clear();
      server.requests.length = 0;
      Object.assign(mode, DEFAULT_MODE);
    },
    close: () => server.close(),
  };
}

export interface FakeOAuthConnectorOptions {
  key: string;
  host: string;
  flow: ConnectorOAuth['flow'];
  /** Gives the connector the vendor's `/revoke`. */
  revoke?: boolean;
  clientAuth?: ConnectorOAuth['clientAuth'];
  scopes?: string[];
  extraParams?: Record<string, string>;
}

/**
 * A test-only OAuth connector for the fake vendor at `host` (feature `connectors.oauth`): one
 * operation `me`, `GET https://<host>/api/me` with the access token as bearer, also its test.
 * A key already registered returns that connector, so several files can share one key.
 */
export function defineFakeOAuthConnector(opts: FakeOAuthConnectorOptions): ConnectorDef {
  const existing = getConnector(opts.key);
  if (existing !== undefined) return existing;
  const env = `OAUTH_FAKE_${opts.key.toUpperCase()}`;
  const base = `https://${opts.host}`;
  return defineConnector({
    key: opts.key,
    feature: 'connectors.oauth',
    nameKey: `connectors:${opts.key}.name`,
    hosts: { fixed: [opts.host] },
    settings: [],
    secrets: [],
    operations: [
      {
        key: 'me',
        labelKey: `connectors:${opts.key}.operations.me.label`,
        input: [],
        output: [{ name: 'id', type: 'text', labelKey: `connectors:${opts.key}.outputs.id` }],
        build: () => ({
          method: 'GET',
          url: `${base}/api/me`,
          headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
        }),
        read: (res) => {
          const body = JSON.parse(Buffer.from(res.body).toString('utf8')) as { id?: unknown };
          return { id: typeof body.id === 'string' ? body.id : '' };
        },
      },
    ],
    test: { operation: 'me', input: {} },
    oauth: {
      flow: opts.flow,
      ...(opts.flow === 'code' ? { authorizeUrl: `${base}/authorize` } : {}),
      tokenUrl: `${base}/token`,
      scopes: opts.scopes ?? ['me.read'],
      clientIdEnv: `${env}_CLIENT_ID`,
      clientSecretEnv: `${env}_CLIENT_SECRET`,
      ...(opts.extraParams !== undefined ? { extraParams: opts.extraParams } : {}),
      ...(opts.revoke === true ? { revokeUrl: `${base}/revoke` } : {}),
      ...(opts.clientAuth !== undefined ? { clientAuth: opts.clientAuth } : {}),
    },
  });
}
