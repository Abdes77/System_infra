// The limits of a plan in words, for every staff page that shows one. A limit key the platform
// knows has a name in `admin.limitNames` (the key with `_` for each dot: a dot would nest in the
// catalog); any other key is shown as it is (the limits come from the data, board order 119).
import { QUOTA_KEYS } from '@erp/api-contract';
import { CONFIG_LIMIT_KEYS, DEFAULT_CONFIG_LIMITS, FAIR_USE } from '@erp/config';
import type { useTranslation } from '@erp/i18n';

/** Roles per user without a value (`ROLES_PER_USER_DEFAULT`; a test compares the two). */
const ROLES_PER_USER = 200;

/** The keys the parts of the platform read from a plan that are in no list the browser has. */
const OTHER_KEYS = [
  'seats',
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
