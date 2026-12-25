// Account hosts (docs/design/part-40-sources.md 6.1): the hosts of a vendor that gives every
// customer one of its own. A connector names the closed list its host is taken from (`choices`) or
// the fixed ending one name stands before (`label`), and the required setting that holds the choice
// or the name. This module is pure: the form, the check of a form and the hosts it gives for a set
// of settings. `registry.ts` is the one caller: `accountHosts` there throws where this answers null.
//
// The setting is a tenant's text, so nothing here trusts it or the connector's own pattern: a host
// is given only when the finished name passes `isExactHost` and stands before the ending as the
// form says. Nothing is repaired (no trimming, no lower case), and no wildcard is ever made.
import type { JsonObject } from '@erp/config';
import { parseUrl } from '@erp/egress';

/** The hosts of one account: exact names in lower case. */
export interface AccountHostPair {
  /** Where the operations call. */
  api: string;
  /** Where the connection signs in; the `api` host when the form names no other. */
  oauth: string;
}

/** Exactly one of `choices` and `label`. */
export interface AccountHosts {
  /** The required setting that holds the choice (type `choice`) or the name (type `text`). */
  setting: string;
  /** A closed list: the setting's value to its hosts. Several choices may share an `oauth` host. */
  choices?: Record<string, { api: string; oauth?: string }>;
  /** One name before a fixed ending. */
  label?: {
    /** A regular expression source the whole first part must match (data, not code). */
    pattern: string;
    /** The fixed ending with its first dot: `.my.vendor.example`. */
    suffix: string;
    /** The second parts a name may have before the ending (`name.sandbox`); none when absent. */
    seconds?: readonly string[];
    /** The one sign-in host of every account. */
    oauth?: string;
  };
}

/** What the check of a form reads of a connector's settings. */
interface SettingField {
  name: string;
  type: string;
  required?: boolean;
  options?: readonly string[];
}

const HOST_PART = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/** The last part of a full name: letters only, so no address (`127.0.0.1`, `0x7f`) is a name. */
const LAST_PART = /^[a-z]{2,63}$/;
const MAX_HOST = 253;

/** One part of a host name: 1 to 63 of a-z, 0-9 and an inner `-`, and no punycode. */
const isHostPart = (part: string): boolean => HOST_PART.test(part) && !part.startsWith('xn--');

/** A full host name, written exactly as the URL parser gives it back. */
export function isExactHost(host: unknown): host is string {
  if (typeof host !== 'string' || host.length > MAX_HOST) return false;
  const parts = host.split('.');
  if (parts.length < 2 || !parts.every(isHostPart)) return false;
  if (!LAST_PART.test(parts[parts.length - 1] as string)) return false;
  const url = `https://${host}/`;
  // `href` is the whole URL again: a user, a port, a path or a changed letter would show in it.
  const parsed = parseUrl(url);
  return parsed?.href === url && parsed.host === host && parsed.pathname === '/';
}

const wholeMatch = (pattern: string): RegExp => new RegExp(`^(?:${pattern})$`);

/** What a name before the ending makes, or null; whether that is a host is `isExactHost`'s to say. */
function labelHost(label: NonNullable<AccountHosts['label']>, name: string): string | null {
  // Before the pattern runs: a pattern never sees a text no host could hold.
  if (name.length > MAX_HOST) return null;
  const [first = '', second, ...more] = name.split('.');
  if (more.length > 0) return null;
  if (second !== undefined && !(label.seconds ?? []).includes(second)) return null;
  if (!wholeMatch(label.pattern).test(first)) return null;
  const host = `${name}${label.suffix}`;
  // The name of the sign-in host is no account: an API call would carry the token there.
  return host === label.oauth ? null : host;
}

/** The hosts the settings name, or null when they name none of the form's. */
export function accountHostsOf(form: AccountHosts, settings: JsonObject): AccountHostPair | null {
  const value = Object.hasOwn(settings, form.setting) ? settings[form.setting] : undefined;
  if (typeof value !== 'string') return null;
  let api: string | null = null;
  let oauth: string | undefined;
  if (form.choices !== undefined) {
    // An own member only: `constructor` or `__proto__` is no choice.
    const choice = Object.hasOwn(form.choices, value) ? form.choices[value] : undefined;
    if (choice === undefined) return null;
    ({ api, oauth } = choice);
  } else if (form.label !== undefined) {
    api = labelHost(form.label, value);
    oauth = form.label.oauth;
  }
  if (api === null) return null;
  const hosts = { api, oauth: oauth ?? api };
  // The proof, whatever the pattern let through and wherever the text came from.
  return isExactHost(hosts.api) && isExactHost(hosts.oauth) ? hosts : null;
}

/** Whether the form names a sign-in host anywhere; without one `api` and `oauth` are one host. */
export function namesOauthHost(form: AccountHosts): boolean {
  return [form.label, ...Object.values(form.choices ?? {})].some((h) => h?.oauth !== undefined);
}

/**
 * The hosts of a form as text for a list on a screen: the closed list, or `*` and the ending, then
 * the sign-in hosts, each once. Never for a policy: `*` there would be a wildcard.
 */
export function accountHostsShown(form: AccountHosts): string[] {
  const choices = Object.values(form.choices ?? {});
  const label = form.label;
  return [
    ...new Set([
      ...choices.map((choice) => choice.api),
      ...(label === undefined ? [] : [`*${label.suffix}`]),
      ...[...choices, label].flatMap((hosts) => hosts?.oauth ?? []),
    ]),
  ];
}

/**
 * Names a pattern must refuse: each ends the host early, moves it or is no host part. The finished
 * host is checked whatever the pattern says; a pattern that lets one of these through was not
 * written for a host name. `xn--` is not tried: it has the shape of a good name (`name--box`), so
 * only `isHostPart` tells the two apart.
 */
const HOSTILE_PARTS: readonly string[] = [
  ...['', '-', '-acme', 'acme-', 'a'.repeat(64), 'Acme', 'ACME', 'ac_me', '*', '__proto__'],
  ...['.', '.acme', 'acme.', 'acme.evil', 'evil.example', '127.0.0.1', '[::1]', 'acme:443'],
  ...['evil.example/', 'acme/x', '/acme', 'acme\\x', 'evil.example\\', 'x@evil', '@acme'],
  ...['acme#x', 'evil.example#', 'acme?x', 'evil.example?', 'acme%2eevil', 'acme%00', '$&'],
  ...['acme\uff0eevil', 'acme\u3002evil', 'acme\uff61evil', 'ac\u00adme', 'ac\u200bme'],
  ...['\u0430cme', 'acm\u00e9', '\uff41cme', '\u212aelvin', '{{secret:token}}', '{api}', '{oauth}'],
  ...[' acme', 'acme ', 'ac me', 'acme\t', 'acme\n', '\nacme', 'acme\r\nx', 'acme\u0000'],
];

/** Why the `choices` of a form are refused, or null. */
function choicesIssue(
  choices: NonNullable<AccountHosts['choices']>,
  field: SettingField,
): string | null {
  const names = Object.keys(choices);
  if (names.length === 0) return 'lists no choice';
  if (field.type !== 'choice') return `needs the setting ${field.name} to be of type choice`;
  const options = [...(field.options ?? [])].sort();
  if (JSON.stringify(options) !== JSON.stringify(names.sort())) {
    return `has choices that differ from the options of ${field.name}`;
  }
  const seen = new Set<string>();
  for (const name of names) {
    const { api, oauth } = choices[name] ?? {};
    if (!isExactHost(api)) return `choice ${name} has an api host that is no full name`;
    if (oauth !== undefined && !isExactHost(oauth)) {
      return `choice ${name} has an oauth host that is no full name`;
    }
    if (seen.has(api)) return `has two choices with the api host ${api}`;
    seen.add(api);
  }
  // As with `label`: an API call of the one would carry its token to where the other signs in.
  for (const name of names) {
    const { oauth } = choices[name] ?? {};
    if (oauth !== undefined && oauth !== choices[name]?.api && seen.has(oauth)) {
      return `choice ${name} has the api host of another choice as its sign-in host: ${oauth}`;
    }
  }
  return null;
}

/** Why the `label` of a form is refused, or null. */
function labelIssue(label: NonNullable<AccountHosts['label']>, field: SettingField): string | null {
  if (field.type !== 'text') return `needs the setting ${field.name} to be of type text`;
  const { pattern, suffix, seconds, oauth } = label;
  if (typeof suffix !== 'string' || !suffix.startsWith('.') || !isExactHost(suffix.slice(1))) {
    return 'has a suffix that is not a dot and a full name of two parts or more';
  }
  if (seconds !== undefined) {
    if (!Array.isArray(seconds) || seconds.length === 0) return 'has seconds that list nothing';
    if (!seconds.every((part) => typeof part === 'string' && isHostPart(part))) {
      return 'has seconds that are no single host parts';
    }
  }
  if (oauth !== undefined && !isExactHost(oauth)) return 'has an oauth host that is no full name';
  if (typeof pattern !== 'string') return 'has no pattern';
  let whole: RegExp;
  try {
    // By itself first: `a)|(?:b` is an expression only inside the group, and ends it early.
    new RegExp(pattern);
    whole = wholeMatch(pattern);
  } catch {
    return 'has a pattern that is no regular expression';
  }
  const passed = HOSTILE_PARTS.find((name) => whole.test(name));
  return passed === undefined
    ? null
    : `has a pattern that is too wide: it passes ${JSON.stringify(passed)}`;
}

/** Why `defineConnector` refuses a form with the connector's settings, or null. */
export function accountFormIssue(
  form: AccountHosts,
  settings: readonly SettingField[],
): string | null {
  const { choices, label } = form;
  if ((choices === undefined) === (label === undefined)) {
    return 'needs exactly one of choices and label';
  }
  const named = settings.filter((s) => s.name === form.setting);
  const [field] = named;
  if (field === undefined) return `take their name from a missing setting ${form.setting}`;
  if (named.length > 1) return `take their name from ${form.setting}, declared twice`;
  if (field.required !== true) return `need the setting ${form.setting} to be required`;
  return choices !== undefined
    ? choicesIssue(choices, field)
    : labelIssue(label as NonNullable<typeof label>, field);
}
