// @erp/server/testing: helpers of the server tests (docs/contracts/tenancy.md §9). Stubs: every
// function throws until the step named in its message replaces it. Nothing outside tests
// imports this file.

export interface SeedTenantInput {
  /** Unique per call. */
  subdomain: string;
  /** A plan key, for example 'standard'. */
  plan: string;
  /** Email addresses; the first is the owner. An address used before is the same user. */
  users: string[];
}
export interface SeededTenant {
  tenantId: string;
  subdomain: string;
  /** `<subdomain>.<APP_DOMAIN>`. */
  host: string;
  /** User id by email address. */
  users: Record<string, string>;
}
export interface TestSession {
  /** The `cookie` request header that carries the session. */
  cookie: string;
  userId: string;
  host: string;
}
export interface TestCallResult {
  /** The HTTP status. */
  status: number;
  /** The procedure's output, or the error body when the status is not 2xx. */
  data: unknown;
}
export interface TestClient {
  /** Calls a procedure of the tenant API by its dotted name, for example 'me.get'. */
  call(procedure: string, input?: unknown): Promise<TestCallResult>;
  /** `GET https://<host><path>`; redirects are not followed. */
  get(path: string): Promise<Response>;
}
export interface TestApp {
  fetch(request: Request): Promise<Response>;
  /** A client on one hostname, with a session's cookie or (null) without one. */
  as(session: { cookie: string } | null, host: string): TestClient;
}

function notBuilt(name: string, step: string): never {
  throw new Error(`${name} is not built yet (step ${step})`);
}

/** A tenant with its organization and members, ready to sign in to. */
export function seedTenant(_input: SeedTenantInput): Promise<SeededTenant> {
  return notBuilt('seedTenant', 'S038');
}

/** Signs in by email code on a hostname, through `authRouter()` and the fake inbox. */
export function signInAs(_email: string, _host: string): Promise<TestSession> {
  return notBuilt('signInAs', 'S038');
}

/** The client API made by `createApp`, without a network. */
export function testApp(): TestApp {
  return notBuilt('testApp', 'S039');
}
