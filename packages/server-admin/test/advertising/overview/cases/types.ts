// Track TADO: the shapes of the worked cases (autobuild/steps/TADO-contract.md section 4). The
// cases were written before the code they judge: a later step meets them and does not change them.
// `src/advertising/health.ts` exports `AdsHealth` and `AdsHealthFacts` again with the same shape.

export type AdsHealth = 'ok' | 'watch' | 'bad';

export interface AdsHealthFacts {
  /** ISO, UTC; "today", the month and every age are counted from it. */
  now: string;
  /** null: never read. */
  state: 'off' | 'starting' | 'on' | 'stopping' | null;
  /** Could not be read this time. */
  unreadable: boolean;
  /** UTC days; older ones may be in it. */
  alarms: readonly { code: string; day: string }[];
  platforms: readonly {
    platform: string;
    /** The earliest standing stop over it: tenant, platform or all. */
    stoppedAt: string | null;
    sealed: boolean;
    breakerOpen: boolean;
    /** Campaigns of ours that may be active. */
    campaigns: number;
    inFlight: number;
    /** When the two numbers were read. */
    readAt: string | null;
  }[];
  /**
   * The oldest day figures reach, over accounts with running campaigns; an account without any
   * figure counts with the day before its first campaign ran; null: none runs.
   */
  figuresDay: string | null;
  /** The oldest change `unknown` or `sending`. */
  inDoubtSince: string | null;
  /** Accounts paused for a cause other than a stop. */
  pausedOther: number;
  budgetMinor: number | null;
  shareMinor: number | null;
  spentMinor: number | null;
  unlistedMinor: number | null;
  managedRunning: number;
  fundsLeftMinor: number | null;
  proposed: number;
  /** Staff tasks that people must end. */
  staffTasks: number;
  mixedCurrency: boolean;
}

/** One state of a tenant and what `adsHealth(facts)` answers for it. */
export interface HealthCase {
  name: string;
  facts: AdsHealthFacts;
  health: AdsHealth | null;
  reasons: readonly string[];
}

/** How far a stop is (Q41.1922); each number is counted in tenants but for `campaigns`. */
export interface Pausing {
  /** Active tenants with a pair in the set; = confirmed + running + notRead. */
  toCheck: number;
  confirmed: number;
  running: number;
  /** Not reached, unreadable, slow, switched off, platform not asked, too old. */
  notRead: number;
  /** Campaigns of ours that may be active, over all pairs. */
  campaigns: number;
  /** Of `running` and `notRead`: no key, so nobody will pause them. */
  keyOff: number;
  /** Tenants that are not active, have a pair, and are not confirmed. */
  closed: number;
  /** confirmed === toCheck && closed === 0 */
  done: boolean;
}

/** Times in seconds; the first stop is at 0. */
export interface StopCase {
  /** 1 to 15 of KAD34, null for a further case; 12 is not here (`read-tenant.test.ts`). */
  path: number | null;
  name: string;
  /** `platform`: 'all' or one of the six. */
  stops: { platform: string; at: number }[];
  /** `expect`: one `Pausing` per stop, in their order. */
  moments: { at: number; pairs: StopPair[]; expect: Pausing[] }[];
}

export interface StopPair {
  tenant: string;
  active: boolean;
  switchedOff: boolean;
  platform: string;
  route: 'live' | 'kept_closed' | 'none' | { releasedAt: number };
  /** null: no row. */
  check: {
    readAt: number | null;
    structureAt: number | null;
    openAccounts: number | null;
    campaigns: number | null;
    inFlight: number | null;
    quietSince: number | null;
    keyOff: boolean | null;
    problem: 'unreadable' | 'slow' | null;
  } | null;
  /** The truth at the platform: something of ours can spend now. */
  reallyActive: boolean;
}

export interface SwitchCase {
  name: string;
  via: 'command' | 'procedure';
  command: 'stop' | 'start' | 'seal' | 'unseal' | 'close-breaker' | 'exposure' | 'set-switch';
  before: {
    /** Rows and columns not named are null. */
    platforms: PlatformRow[];
    tenants: {
      tenant: string;
      active: boolean;
      routes: { platform: string; kind: 'live' | 'kept_closed' | 'released' }[];
      worstUsdCents: number | null;
      connectedBudgetUsdCents: number | null;
    }[];
  };
  /** The words of Q41.1920, Q41.1923, Q41.1924. */
  input: Record<string, string | number | boolean | null>;
  killed: 'before_commit' | 'after_commit' | null;
  expect: {
    /** null: killed or refused. */
    answer: { changed: boolean; tenants?: number } | null;
    refusal: { code: 'CONFLICT' | 'VALIDATION'; reason: string; count?: number } | null;
    /** What changed; 'NOW' for the time of the command. */
    columns: { platform: string; column: string; value: string | number | null }[];
    /** Tenants, the first handed out first. */
    wakes: string[];
    audit: { target: string; reason: string; woken: number } | null;
  };
}

export type PlatformRow = { platform: string } & Partial<
  Record<
    | 'stopped_at'
    | 'stopped_by'
    | 'reason'
    | 'sealed_at'
    | 'breaker_until'
    | 'breaker_reason'
    | 'leads_off_at'
    | 'events_off_at'
    | 'public_off_at'
    | 'results_off_at'
    | 'updated_at',
    string | null
  >
> & { exposure_max_usd_cents?: number | null };

export type Caller =
  | 'owner'
  | 'support'
  | 'only advertising.read'
  | 'only advertising.manage'
  | 'only advertising.money'
  | 'no permission'
  | 'no session'
  | 'no second factor';

export interface PermissionCase {
  procedure: string;
  permission: 'advertising.read' | 'advertising.manage' | 'advertising.money';
  changes: boolean;
  /** As `src/gate.ts` answers. */
  answers: Record<Caller, 'passes' | 'FORBIDDEN' | 'UNAUTHENTICATED'>;
}
