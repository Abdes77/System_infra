// Which kind of address the app was opened on: a workspace (`acme.<TENANT_DOMAIN>`, for example
// `acme.ws.localhost`) or the shared address (`app.<APP_DOMAIN>`), where a user of several
// workspaces picks one. The two domains differ in production; a name directly under the tenant
// domain can never be `app` (reserved), so the first label alone tells them apart.
//
// Test hosting (QDEP.2, `DEPLOY_MODE=test`) serves the shared address on `APP_DOMAIN` itself, for
// example `erp-test.vercel.app`, whose first label says nothing. There the kind is learned from
// the client API (`learnHostKind`): `tenants.mine` is a procedure of the shared address, so it
// answers "not found" on every workspace and never on the shared address. The answer is kept per
// hostname in the browser's storage, so the question is asked once per address.

import { allowedAddress } from './outgoing';

export type HostKind = 'app' | 'workspace';

/** The storage key of the kind learned for `hostname`. */
export const hostKindKey = (hostname: string): string => `erp.host-kind.${hostname.toLowerCase()}`;

/** Kinds learned in this page, by hostname (also when the storage cannot be written). */
const learned = new Map<string, HostKind>();

const firstLabelIsApp = (hostname: string): boolean => hostname.split('.')[0] === 'app';

function storageOf(given?: Storage | null): Storage | null {
  if (given !== undefined) return given;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The kind learned before for `hostname`, from this page or the storage; undefined when none. */
function knownKind(hostname: string, storage: Storage | null): HostKind | undefined {
  const here = learned.get(hostname);
  if (here) return here;
  try {
    const stored = storage?.getItem(hostKindKey(hostname));
    return stored === 'app' || stored === 'workspace' ? stored : undefined;
  } catch {
    return undefined;
  }
}

/** True on the shared address: `app.<domain>`, or an address the client API named as such. */
export function isAppHost(hostname: string = window.location.hostname): boolean {
  const name = hostname.toLowerCase();
  if (firstLabelIsApp(name)) return true;
  return knownKind(name, storageOf()) === 'app';
}

export interface LearnHostKindOptions {
  hostname?: string;
  fetch?: typeof fetch;
  /** Default: `localStorage`; null keeps the answer in this page only. */
  storage?: Storage | null;
  /** The longest the start waits for the answer; default 3000 ms. */
  timeoutMs?: number;
}

/**
 * Learns the kind of the address from the client API, once per hostname: `tenants.mine` answers
 * 404 on a workspace (a procedure of the shared address), 401 or 200 on the shared address. Any
 * other answer, a network failure or no answer in time decides nothing: the first-label rule
 * stays, and the next start asks again. `app.<domain>` is never asked about.
 */
export async function learnHostKind(options: LearnHostKindOptions = {}): Promise<HostKind> {
  const hostname = (options.hostname ?? window.location.hostname).toLowerCase();
  if (firstLabelIsApp(hostname)) return 'app';
  const storage = storageOf(options.storage);
  const known = knownKind(hostname, storage);
  if (known) return known;
  const get = options.fetch ?? fetch;
  let status: number;
  try {
    const res = await get('/api/rpc/tenants/mine', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ json: {} }),
      credentials: 'same-origin',
      signal: AbortSignal.timeout(options.timeoutMs ?? 3000),
    });
    status = res.status;
  } catch {
    return 'workspace';
  }
  let kind: HostKind;
  if (status === 404) kind = 'workspace';
  else if (status === 401 || status === 200) kind = 'app';
  else return 'workspace';
  learned.set(hostname, kind);
  try {
    storage?.setItem(hostKindKey(hostname), kind);
  } catch {
    // A full or refused storage keeps the answer in this page only.
  }
  return kind;
}

/** Forgets the kinds learned in this page (tests). */
export function forgetLearnedHostKinds(): void {
  learned.clear();
}

/**
 * The address that redeems a hand-off. The API names the workspace host with `https` and without
 * a port; the browser goes there with the scheme and the port it is using now (local stacks run
 * on `http` and a port, production on `https`). Null for an address the browser is not sent to.
 */
export function redeemUrl(handoffUrl: string, here: Location = window.location): string | null {
  const given = allowedAddress(handoffUrl);
  if (given === null) return null;
  const url = new URL(given);
  url.protocol = here.protocol;
  if (!url.port && here.port) url.port = here.port;
  return allowedAddress(url.href);
}
