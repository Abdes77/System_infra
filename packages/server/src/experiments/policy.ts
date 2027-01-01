// The mode and the hard limits of a kind of test, and whether it is switched off, as every process
// knows them (design part 43, 5.5 and 7.3): at most 10 seconds old (kept.ts), or read now. The
// rules are those of @erp/experiment-rules; this file reads what they are asked with.
import { type ExperimentPolicyRow, platformApi } from '@erp/db';
import {
  ENGINE_LIMITS,
  type LimitSpec,
  limitsComplete,
  type Mode,
  modeInForce,
  type StaffLimits,
} from '@erp/experiment-rules';
import { type Kept, keptReads, type ReadOpts, seamOf } from './kept.ts';
import { type Family, isAutomationKey, type TestKind, testKind } from './kinds.ts';

/** Frozen, with all it holds. */
export interface Policy {
  mode: Mode;
  /** The values as staff saved them; `rev` is 0 without a saved list. */
  limits: StaffLimits;
  /** Switched off for all or for the kind; a tenant's own switch is `tenantOff`. */
  off: boolean;
  /** When the oldest of the reads behind this answer began; ISO, UTC. */
  readonly readAt: string;
}

/** The kind's limits and, unless it watches itself, ENGINE_LIMITS. */
export function limitsOf(kind: TestKind): readonly LimitSpec[] {
  return kind.watchedBy === 'kind' ? kind.limits : [...kind.limits, ...ENGINE_LIMITS];
}

/** The key whose stored mode holds for `kind`, with its family; null when nobody can say that one. */
interface ModeKey {
  key: string;
  family: Family | null;
}

/**
 * The end of the chain of `follows`; null when the chain is a circle. A key that is not registered
 * counts too: staff may have stored a mode for it. Only `automation:` then names its family.
 */
export function modeKeyOf(kind: string): ModeKey | null {
  const seen = new Set<string>();
  let key = kind;
  while (!seen.has(key)) {
    seen.add(key);
    const found = testKind(key);
    if (found?.follows === undefined) {
      const family = isAutomationKey(key) ? 'automation' : found?.family;
      return { key, family: family ?? null };
    }
    key = found.follows;
  }
  return null;
}

/**
 * Mode and limits from rows that were read; pure, so a transaction may ask it with rows it holds.
 * `rows`: the kind's, the families', the followed kind's. `currencies`: those in use now. A kind that
 * is not registered is `staff_first` and incomplete.
 */
export function policyFrom(
  kind: string,
  rows: readonly ExperimentPolicyRow[],
  currencies: readonly string[],
): { mode: Mode; limits: StaffLimits } {
  // `rev` 0: a row that only a lock made.
  const saved = (key: string) => rows.find((row) => row.kind === key && row.rev > 0);
  const row = saved(kind);
  const values = (row?.limits ?? {}) as StaffLimits['values'];
  const registered = testKind(kind);
  const complete =
    registered !== undefined &&
    limitsComplete(limitsOf(registered), values, currencies, row?.confirmed ?? false);
  const from = modeKeyOf(kind);
  const mode = from
    ? modeInForce({
        own: saved(from.key)?.mode ?? null,
        family: (from.family && saved(`family:${from.family}`)?.mode) ?? null,
        isAutomation: from.family === 'automation',
        complete,
      })
    : 'staff_first';
  return { mode, limits: { rev: row?.limitsRev ?? 0, values, complete } };
}

/** The three reads; a test may put others in their place. */
interface Reads {
  policy(kind: string): Promise<readonly ExperimentPolicyRow[]>;
  off(kind: string, tenantId: string | null): Promise<boolean>;
  currencies(kind: TestKind): Promise<readonly string[]>;
}
const seam = seamOf<Reads>({
  policy: (kind) => platformApi().experiment_policy(kind),
  off: (kind, tenantId) => platformApi().experiment_off(kind, tenantId),
  currencies: async (kind) =>
    (await kind.currencies?.({ scope: 'platform', platform: platformApi() })) ?? [],
});

/** By kind. */
const policies = keptReads<readonly ExperimentPolicyRow[]>();
/** By kind and tenant; without a tenant for the kind alone. */
const switches = keptReads<{ off: boolean }>();
/** By kind. */
const currenciesInUse = keptReads<readonly string[]>();

const NAME = 'experiments.policy';

const rowsOf = (kind: string, opts?: ReadOpts) =>
  policies(
    kind,
    {
      name: NAME,
      what: `the policy of the kind "${kind}" was`,
      read: async () => [...(await seam.reads.policy(kind))],
    },
    opts,
  );

function offOf(kind: string, tenantId: string | null, opts?: ReadOpts) {
  const whose = tenantId === null ? '' : ` and the tenant ${tenantId}`;
  return switches(
    JSON.stringify([kind, tenantId]),
    {
      name: NAME,
      what: `the switches of the kind "${kind}"${whose} were`,
      read: async () => ({ off: await seam.reads.off(kind, tenantId) }),
    },
    opts,
  );
}

/** The currencies in use; null when no limit of the kind is per currency, so nobody has to ask. */
function currenciesOf(
  kind: TestKind | undefined,
  opts?: ReadOpts,
): Promise<Kept<readonly string[]>> | null {
  const perCurrency = kind?.limits.some(({ value }) => 'staff' in value && value.per !== undefined);
  if (!kind?.currencies || !perCurrency) return null;
  const source = {
    name: `${NAME}:currencies:${kind.key}`,
    what: `the currencies of the kind "${kind.key}" were`,
    read: async () => [...(await seam.reads.currencies(kind))],
  };
  return currenciesInUse(kind.key, source, opts);
}

/**
 * The mode in force, the limits and the switch of a kind, at most 10 seconds old in this process.
 * `fresh` reads now and throws when a read fails. Without it a failed read answers the value before
 * it, which `readAt` shows; only without such a value it throws. It takes connections of its own:
 * never call it inside a transaction of the platform.
 */
export async function policyOf(kind: string, opts: ReadOpts = {}): Promise<Policy> {
  const from = modeKeyOf(kind)?.key ?? kind;
  const [own, followed, off, currencies] = await Promise.all([
    rowsOf(kind, opts),
    from === kind ? null : rowsOf(from, opts),
    offOf(kind, null, opts),
    currenciesOf(testKind(kind), opts),
  ]);
  // The followed kind and the families out of one read: they decide the mode together.
  const rows = followed ? [...own.filter((row) => row.kind === kind), ...followed] : own;
  const { mode, limits } = policyFrom(kind, rows, currencies ?? []);
  const begun = [own, followed, off, currencies].flatMap((read) => read?.readAt ?? []);
  return Object.freeze({
    mode,
    limits: Object.freeze(limits),
    off: off.off,
    readAt: begun.sort()[0] as string,
  });
}

/**
 * The limits alone, at most 10 seconds old, or as they were read last. For whoever gets no answer of
 * `policyOf`: the list may be known while a switch or the currencies are not. It shares the read that
 * `policyOf` makes. `complete` is not to be relied on: nobody asked for the currencies.
 */
export async function limitsKept(
  kind: string,
  opts: ReadOpts = {},
): Promise<StaffLimits & { readonly readAt: string }> {
  const rows = await rowsOf(kind, opts);
  return { ...policyFrom(kind, rows, []).limits, readAt: rows.readAt };
}

/**
 * Whether tests of the kind are switched off for all, for the kind or for the tenant; kept by kind
 * and tenant, and answered as `policyOf` does it.
 */
export function tenantOff(
  kind: string,
  tenantId: string,
  opts: ReadOpts = {},
): Promise<{ off: boolean; readonly readAt: string }> {
  return offOf(kind, tenantId.toLowerCase(), opts);
}

/** Test seam: replaces the clock or a read, and forgets all that is kept, now and at the undo. */
export const policySeamForTests = seam.replace;
