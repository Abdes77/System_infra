// The limits of a plan in words, for every staff page that shows one. A limit key the platform
// knows has a name in `admin.limitNames` (the key with `_` for each dot: a dot would nest in the
// catalog); any other key is shown as it is (the limits come from the data, board order 119).
import { QUOTA_KEYS } from '@erp/api-contract';
import {
  CONFIG_LIMIT_KEYS,
  DEFAULT_CONFIG_LIMITS,
  FAIR_USE,
  INTAKE_LIMITS,
  PORTAL_ROLES_PER_USER_DEFAULT,
  PORTAL_ROLES_PER_USER_KEY,
  TAX_QUOTES_PER_DAY,
  TAX_QUOTES_PER_PERSON_DAY,
  VOICE_USER_DAY_SECONDS,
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
    ...Object.values(INTAKE_LIMITS).map((limit) => limit.key),
    PORTAL_ROLES_PER_USER_KEY,
    TAX_QUOTES_PER_DAY.key,
    TAX_QUOTES_PER_PERSON_DAY.key,
    VOICE_USER_DAY_SECONDS.key,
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
  ...Object.values(INTAKE_LIMITS).map((limit) => [limit.key, limit.default] as const),
  [PORTAL_ROLES_PER_USER_KEY, PORTAL_ROLES_PER_USER_DEFAULT],
  [TAX_QUOTES_PER_DAY.key, TAX_QUOTES_PER_DAY.default],
  [TAX_QUOTES_PER_PERSON_DAY.key, TAX_QUOTES_PER_PERSON_DAY.default],
  [VOICE_USER_DAY_SECONDS.key, VOICE_USER_DAY_SECONDS.default],
  ['roles.perUser', ROLES_PER_USER],
]);

/** What holds where neither the plan nor an override sets the limit; null: nothing to say. */
export const limitDefault = (key: string): number | null => DEFAULTS.get(key) ?? null;

/** The limits only `@erp/server` reads, with a default of its own (`workflowLimitsOf`). */
const SERVER_DEFAULT = new Set([
  'workflows.runsPerMonth',
  'workflows.callsPerMonth',
  'workflows.emailsPerDay',
  'workflows.active',
]);

/** The quotas: without a value there is none. */
const QUOTAS = new Set<string>(QUOTA_KEYS);

/** 0 and 1 are the two states of these, not an amount. */
const SWITCHES = new Set<string>([FAIR_USE.aiOverage.key, FAIR_USE.limitsEnforce.key]);

/** What holds without a value. `platform`: a default whose figure is not known here. */
export type Unset = { kind: 'noLimit' } | { kind: 'default'; value: number } | { kind: 'platform' };

/**
 * What holds for a limit neither the plan nor an override sets; null where that is not known here,
 * and of a switch. A value of 0 is set: it allows none, for every key (`isLimitValue`).
 */
export function unsetMeaning(key: string): Unset | null {
  if (SWITCHES.has(key)) return null;
  const value = limitDefault(key);
  if (value !== null) return { kind: 'default', value };
  if (SERVER_DEFAULT.has(key)) return { kind: 'platform' };
  return QUOTAS.has(key) ? { kind: 'noLimit' } : null;
}

/** The help line at the field of a limit's value: what 0 and what no value does, where known. */
export function limitHelp(
  t: ReturnType<typeof useTranslation>['t'],
  key: string,
  number: Intl.NumberFormat,
): string | undefined {
  const unset = unsetMeaning(key);
  if (!unset) return undefined;
  if (unset.kind === 'platform') return String(t('limitZero.helpPlatform'));
  return unset.kind === 'noLimit'
    ? String(t('limitZero.helpNoLimit'))
    : String(t('limitZero.helpDefault', { value: number.format(unset.value) }));
}

/** What stands where a limit has no value; null: nothing is known of it. */
export function unsetValue(
  t: ReturnType<typeof useTranslation>['t'],
  key: string,
  number: Intl.NumberFormat,
): string | null {
  const unset = unsetMeaning(key);
  if (!unset) return null;
  if (unset.kind === 'platform') return String(t('limitZero.platform'));
  return unset.kind === 'noLimit'
    ? String(t('limitZero.noLimit'))
    : String(t('limitZero.default', { value: number.format(unset.value) }));
}
