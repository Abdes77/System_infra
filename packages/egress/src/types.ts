// The types of the gate for outgoing calls (docs/design/part-08.md section 4.1).

export type EgressMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface EgressPolicy {
  /** 'api.example.com' (exact) or '*.example.com' (one label or more below, never the apex). */
  hosts: readonly string[];
  /** Default [443]. */
  ports?: readonly number[];
  /** Default 0, at most 5; each hop is checked again. */
  maxRedirects?: number;
  /** Default 10 000, at most 15 000. */
  timeoutMs?: number;
  /** Default 1 048 576. */
  maxResponseBytes?: number;
  /** Default 262 144, at most 6 291 456. */
  maxRequestBytes?: number;
}

export interface EgressRequest {
  method: EgressMethod;
  /** May hold {{secret:<name>}} in path and query. */
  url: string;
  /** Values may hold {{secret:<name>}}. */
  headers?: Readonly<Record<string, string>>;
  /** At most 262 144 bytes, or the policy's `maxRequestBytes`. */
  body?: string | Uint8Array;
  /** Injected inside the gate only. */
  secrets?: Readonly<Record<string, string>>;
}

/** What a call is remembered as: placeholders kept, no query. */
export interface EgressCallRecord {
  method: EgressMethod;
  host: string;
  path: string;
}

export interface EgressResponse {
  status: number;
  /** Lower-case names; secret values replaced with [secret]. */
  headers: Record<string, string>;
  /** Secret values replaced. */
  body: Uint8Array;
  /** The address connected to. */
  address: string;
  ms: number;
  call: EgressCallRecord;
}

export type EgressErrorCode =
  | 'scheme'
  | 'credentials_in_url'
  | 'ip_literal'
  | 'port'
  | 'host_not_allowed'
  | 'host_blocked'
  | 'self_host'
  | 'dns_failed'
  | 'address_not_public'
  | 'header_not_allowed'
  | 'secret_unknown'
  | 'body_too_large'
  | 'response_too_large'
  | 'timeout'
  | 'connect_failed'
  | 'tls'
  | 'too_many_redirects';

export class EgressError extends Error {
  readonly code: EgressErrorCode;
  readonly call?: EgressCallRecord;

  constructor(code: EgressErrorCode, call?: EgressCallRecord, message?: string) {
    super(message ?? `egress refused: ${code}`);
    this.name = 'EgressError';
    this.code = code;
    if (call !== undefined) this.call = call;
  }
}

export type CheckResult = { ok: true; host: string } | { ok: false; code: EgressErrorCode };

export interface Egress {
  /** Checks the URL against the policy without any network (no DNS). */
  check(url: string, policy: EgressPolicy): CheckResult;
  request(req: EgressRequest, policy: EgressPolicy): Promise<EgressResponse>;
}

/** The platform's own settings for the URL check: the block list and the platform's domains. */
export interface CheckSettings {
  blocked: readonly string[];
  selfDomains: readonly string[];
}
