// The limits of a plan in words, for every staff page that shows one. A limit key the platform
// knows has a name in `admin.limitNames` (the key with `_` for each dot: a dot would nest in the
// catalog); any other key is shown as it is (the limits come from the data, board order 119).
import { QUOTA_KEYS } from '@erp/api-contract';
import {
  CONFIG_LIMIT_KEYS,
  configLimitsOf,
  DEFAULT_CONFIG_LIMITS,
  FAIR_USE,
  fairUseOf,
} from '@erp/config';
import type { useTranslation } from '@erp/i18n';

/** Roles per user without a value (`ROLES_PER_USER_DEFAULT`; a test compares the two). */
const ROLES_PER_USER = 200;

/** The keys the parts of the platform read from a plan that are in no list the browser has. */
const OTHER_KEYS = [
  'seats',
  'aiRequests',
  'roles.perUser',
  'workflows.runsPerMonth',
  'workflows.callsPerMonth',
  'workflows.emailsPerDay',
  'workflows.active',
  'email.perDay',
  'email.domains_max',
  'email.external',
  'org.unitsMax',
  'org.groupsMax',
  'org.unitsPerUser',
  'money.entities',
  'webhooks.endpoints',
];

/** Every limit key that has a name, sorted. */
export const KNOWN_LIMIT_KEYS: readonly string[] = [
  ...new Set<string>([
    ...QUOTA_KEYS,
    ...Object.values(CONFIG_LIMIT_KEYS),
    ...Object.values(FAIR_USE).map((limit) => limit.key),
    ...OTHER_KEYS,
  ]),
].sort();

export const limitNameKey = (key: string): string => `limitNames.${key.replaceAll('.', '_')}`;

/** A readable name of a limit, else the key itself. `t` is of the namespace `admin`. */
export function limitName(t: ReturnType<typeof useTranslation>['t'], key: string): string {
  return KNOWN_LIMIT_KEYS.includes(key) ? String(t(limitNameKey(key))) : key;
}

const DEFAULTS = new Map<string, number | null>([
  ...(Object.keys(CONFIG_LIMIT_KEYS) as (keyof typeof CONFIG_LIMIT_KEYS)[]).map(
    (member) => [CONFIG_LIMIT_KEYS[member], DEFAULT_CONFIG_LIMITS[member]] as const,
  ),
  ...Object.values(FAIR_USE).map((limit) => [limit.key, limit.default] as const),
  ['roles.perUser', ROLES_PER_USER],
]);

/** What holds where neither the plan nor an override sets the limit; null: nothing to say. */
export const limitDefault = (key: string): number | null => DEFAULTS.get(key) ?? null;

/**
 * The limits only `@erp/server` reads (`workflowLimitsOf`) that count from 1 on, else the server's
 * own default holds; a test compares them with it. The other `OTHER_KEYS` but `roles.perUser` take
 * 0 as a value of its own ("none", or "held"), so nothing is said of it.
 */
const FROM_ONE = new Set([
  'workflows.runsPerMonth',
  'workflows.callsPerMonth',
  'workflows.emailsPerDay',
  'workflows.active',
]);

/** What a limit of 0 does: it does not block. `platform`: a default whose figure is not known here. */
export type Zero = { kind: 'noLimit' } | { kind: 'default'; value: number } | { kind: 'platform' };

/**
 * What 0 does for a key, asked of the code that reads it; null where that is not known here (the
 * limit may well block at 0, so nothing is said). `limits.enforce` reads 0 as a value of its own.
 */
export function zeroMeaning(key: string): Zero | null {
  const zero = { [key]: 0 };
  for (const member of Object.keys(FAIR_USE) as (keyof typeof FAIR_USE)[]) {
    if (FAIR_USE[member].key !== key) continue;
    const read = fairUseOf(zero)[member];
    if (read === null) return { kind: 'noLimit' };
    return read === 0 ? null : { kind: 'default', value: read };
  }
  for (const member of Object.keys(CONFIG_LIMIT_KEYS) as (keyof typeof CONFIG_LIMIT_KEYS)[]) {
    if (CONFIG_LIMIT_KEYS[member] === key) {
      return { kind: 'default', value: configLimitsOf(zero)[member] };
    }
  }
  if (FROM_ONE.has(key)) return { kind: 'platform' };
  // Read by `@erp/permissions`, which this app does not depend on: a positive number or this.
  return key === 'roles.perUser' ? { kind: 'default', value: ROLES_PER_USER } : null;
}

/** The help line at the field of a limit's value; undefined where nothing is known of 0. */
export function zeroHelp(
  t: ReturnType<typeof useTranslation>['t'],
  key: string,
  number: Intl.NumberFormat,
): string | undefined {
  const zero = zeroMeaning(key);
  if (!zero) return undefined;
  if (zero.kind === 'platform') return String(t('limitZero.helpPlatform'));
  return zero.kind === 'noLimit'
    ? String(t('limitZero.helpNoLimit'))
    : String(t('limitZero.helpDefault', { value: number.format(zero.value) }));
}

/** What stands for a value of 0 in a row; null: the 0 itself. */
export function zeroValue(
  t: ReturnType<typeof useTranslation>['t'],
  key: string,
  number: Intl.NumberFormat,
): string | null {
  const zero = zeroMeaning(key);
  if (!zero) return null;
  if (zero.kind === 'platform') return String(t('limitZero.platform'));
  return zero.kind === 'noLimit'
    ? String(t('limitZero.noLimit'))
    : String(t('limitZero.default', { value: number.format(zero.value) }));
}
