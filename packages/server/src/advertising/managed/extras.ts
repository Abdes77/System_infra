// What a platform can do beside the common `WireManager` (Q41.1206), and the one place to register it:
// the server does not import a wire before its binding exists. The operations are only kept here; the
// door calls them.
import type {
  AdsPlatform,
  Page,
  Paged,
  WireOperation,
  WireRequest,
} from '../transport/wire-types.ts';
import type { TransferEntry } from './deposit-match.ts';

/** A TikTok account linked to our Business Center. */
export interface LinkedIdentity {
  id: string;
  name: string;
}

export interface ManagedExtras {
  platform: AdsPlatform;
  /** The account a finished manager request moves money of or closes. Read from the request. */
  targetOf?(request: WireRequest): string | null;
  /** `from` and `to` are instants, both included. */
  listTransfers?: WireOperation<
    Page & { accountId: string; from: string; to: string },
    Paged<TransferEntry>
  >;
  /** Smallest amount in, largest back; null: the platform does not say. */
  transferRoom?: WireOperation<
    { accountId: string },
    { minInMinor: number | null; maxBackMinor: number | null }
  >;
  closeAccount?: WireOperation<{ accountId: string }, { ok: true }>;
  listTrades?: WireOperation<Page, Paged<{ id: string; name: string; parentId: string | null }>>;
  /** Only identities of the kind BC_AUTH_TT of our Business Center, asked for one advertising account. */
  listLinkedIdentities?: WireOperation<Page & { accountId: string }, Paged<LinkedIdentity>>;
}

/** The operations our manager account is asked for: seven of `WireManager`, and those only here. */
export type ManagedName =
  | 'createAccount'
  | 'findAccounts'
  | 'requestIdentity'
  | 'identityState'
  | 'readBalance'
  | 'moveBalance'
  | 'closeAccount'
  | 'listTransfers'
  | 'transferRoom'
  | 'listTrades'
  | 'listLinkedIdentities';

/** What a name asks of the registration of its platform; 'wire': nothing, the wire alone says. */
const NEEDS: Readonly<Record<ManagedName, 'wire' | 'targetOf' | 'member'>> = {
  createAccount: 'wire',
  findAccounts: 'wire',
  requestIdentity: 'wire',
  identityState: 'wire',
  readBalance: 'wire',
  moveBalance: 'targetOf',
  closeAccount: 'targetOf',
  listTransfers: 'member',
  transferRoom: 'member',
  listTrades: 'member',
  listLinkedIdentities: 'member',
};

const registered = new Map<AdsPlatform, ManagedExtras>();

/** Once per platform, at start-up; a second registration throws. */
export function registerManagedExtras(extras: ManagedExtras): void {
  if (registered.has(extras.platform)) {
    throw new Error(`registerManagedExtras: ${extras.platform} is registered already`);
  }
  registered.set(extras.platform, extras);
}

export const managedExtrasOf = (platform: AdsPlatform): ManagedExtras | null =>
  registered.get(platform) ?? null;

/**
 * Whether the registration of the platform allows the operation; an unknown name is refused. A transfer
 * and a closing need `targetOf`, whatever the wire has: without it nobody can say whose account a
 * request names. Whether the wire itself has the operation is not said here.
 */
export function mayUse(platform: AdsPlatform, name: ManagedName): boolean {
  if (!Object.hasOwn(NEEDS, name)) return false;
  const needs = NEEDS[name];
  if (needs === 'wire') return true;
  const extras = registered.get(platform);
  if (needs === 'targetOf') return typeof extras?.targetOf === 'function';
  return extras?.[name as keyof ManagedExtras] !== undefined;
}

export function resetManagedExtrasForTests(): void {
  if ((process.env.APP_ENV ?? '').trim().toLowerCase() !== 'test') {
    throw new Error('resetManagedExtrasForTests: only with APP_ENV=test');
  }
  registered.clear();
}
