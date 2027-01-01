// What seven settings pages say to a refused call (TBLK1S03): every code, reason and issue their
// own `problemOf` knew before `@erp/ui/problem`, with the key it gave, written out; and every key a
// map can give is a text of the catalog.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type ProblemMap, problemOf } from '@erp/ui/problem';
import { describe, expect, it } from 'vitest';
import { CONNECTION_PROBLEMS, connectionProblem } from '../src/views/settings/connections';
import { DOMAIN_PROBLEMS } from '../src/views/settings/domain-page';
import { EMAIL_PROBLEMS, emailProblem, isStale } from '../src/views/settings/email/common';
import { GROUP_PROBLEMS } from '../src/views/settings/groups';
import { MEMBER_ORG_PROBLEMS } from '../src/views/settings/member-org';
import { MEMBER_PROBLEMS, memberProblem } from '../src/views/settings/members';
import { ORGANISATION_PROBLEMS } from '../src/views/settings/organisation';

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));

interface Page {
  name: string;
  map: ProblemMap;
  fallback: string;
  keyOf(error: unknown): string;
  /** The catalog's texts the keys stand under. */
  texts: unknown;
  /** A code, `CODE:reason` or `VALIDATION:issue`, and the key of its text. */
  cases: [refusal: string, key: string][];
}

const PAGES: Page[] = [
  {
    name: 'organisation',
    map: ORGANISATION_PROBLEMS,
    fallback: 'errors.generic',
    keyOf: (error) => problemOf(error, ORGANISATION_PROBLEMS, 'errors.generic').key,
    texts: en.shell.organisation,
    cases: [
      ['CONFLICT', 'reloaded'],
      ['CONFLICT:version', 'reloaded'],
      ['FORBIDDEN', 'errors.forbidden'],
      ['VALIDATION:cycle', 'errors.cycle'],
      ['VALIDATION:too_deep', 'errors.too_deep'],
      ['VALIDATION:code_taken', 'errors.code_taken'],
      ['VALIDATION:unknown_org_unit', 'errors.unknown_org_unit'],
      ['VALIDATION:archived_org_unit', 'errors.archived_org_unit'],
      ['VALIDATION:out_of_range', 'errors.out_of_range'],
      ['VALIDATION:invalid_code', 'errors.invalid_code'],
      ['VALIDATION:invalid_name', 'errors.invalid_name'],
      ['VALIDATION:exceeds_own_rights', 'errors.exceeds_own_rights'],
      ['NOT_FOUND', 'errors.generic'],
    ],
  },
  {
    name: 'members',
    map: MEMBER_PROBLEMS,
    fallback: 'generic',
    keyOf: (error) => memberProblem(error).key,
    texts: en.shell.members.errors,
    cases: [
      ['SEAT_LIMIT', 'seatLimit'],
      ['NOT_FOUND', 'notFound'],
      ['FORBIDDEN', 'forbidden'],
      ['VALIDATION:already_invited', 'alreadyInvited'],
      ['VALIDATION:user_is_already_invited_to_this_organization', 'alreadyInvited'],
      ['VALIDATION:already_a_member', 'alreadyMember'],
      ['VALIDATION:user_is_already_a_member_of_this_organization', 'alreadyMember'],
      ['VALIDATION:invalid_email', 'invalidEmail'],
      ['VALIDATION:unknown_role', 'unknownRole'],
      ['VALIDATION:portal_role', 'portalRole'],
      ['VALIDATION:self', 'self'],
      ['VALIDATION:exceeds_own_rights', 'exceeds'],
      ['VALIDATION:last_admin', 'lastAdmin'],
      ['VALIDATION:out_of_range', 'tooManyRoles'],
      ['VALIDATION:rate_limited', 'generic'],
      ['CONFLICT', 'generic'],
    ],
  },
  {
    name: 'domain',
    map: DOMAIN_PROBLEMS,
    fallback: 'generic',
    keyOf: (error) => problemOf(error, DOMAIN_PROBLEMS).key,
    texts: en.shell.domain.errors,
    cases: [
      ['CONFLICT:hostname_taken', 'taken'],
      ['CONFLICT:hostname_proof', 'proof'],
      ['CONFLICT', 'generic'],
      ['CONFLICT:other', 'generic'],
      ['NOT_FOUND', 'notFound'],
      ['FORBIDDEN', 'forbidden'],
      ['VALIDATION:invalid', 'invalid'],
      ['VALIDATION:reserved', 'reserved'],
      ['VALIDATION:too_many', 'tooMany'],
    ],
  },
  {
    name: 'groups',
    map: GROUP_PROBLEMS,
    fallback: 'generic',
    keyOf: (error) => problemOf(error, GROUP_PROBLEMS).key,
    texts: en.shell.userGroups.errors,
    cases: [
      ['NOT_FOUND', 'NOT_FOUND'],
      ['CONFLICT', 'CONFLICT'],
      ['CONFLICT:version', 'CONFLICT'],
      ['VALIDATION:key_taken', 'key_taken'],
      ['VALIDATION:invalid_key', 'invalid_key'],
      ['VALIDATION:invalid_name', 'invalid_name'],
      ['VALIDATION:archived_group', 'archived_group'],
      ['VALIDATION:out_of_range', 'out_of_range'],
      ['VALIDATION:exceeds_own_rights', 'exceeds_own_rights'],
      ['FORBIDDEN', 'generic'],
    ],
  },
  {
    name: 'member-org',
    map: MEMBER_ORG_PROBLEMS,
    fallback: 'generic',
    keyOf: (error) => problemOf(error, MEMBER_ORG_PROBLEMS).key,
    texts: en.shell.memberOrg.errors,
    cases: [
      ['NOT_FOUND', 'NOT_FOUND'],
      ['VALIDATION:primary_not_unique', 'primary_not_unique'],
      ['VALIDATION:archived_org_unit', 'archived_org_unit'],
      ['VALIDATION:archived_group', 'archived_group'],
      ['VALIDATION:out_of_range', 'out_of_range'],
      ['VALIDATION:exceeds_own_rights', 'exceeds_own_rights'],
      ['CONFLICT', 'generic'],
      ['FORBIDDEN', 'generic'],
    ],
  },
  {
    name: 'email',
    map: EMAIL_PROBLEMS,
    fallback: 'generic',
    keyOf: emailProblem,
    texts: en.email.errors,
    cases: [
      ['CONFLICT:domain_taken', 'domain_taken'],
      ['CONFLICT:address_taken', 'address_taken'],
      ['CONFLICT:stale_version', 'stale_version'],
      ['CONFLICT', 'generic'],
      ['CONFLICT:other', 'generic'],
      ['NOT_FOUND', 'not_found'],
      ['FORBIDDEN', 'forbidden'],
      ['VALIDATION:invalid_domain', 'invalid_domain'],
      ['VALIDATION:reserved_domain', 'reserved_domain'],
      ['VALIDATION:too_many_domains', 'too_many_domains'],
      ['VALIDATION:trial_no_domain', 'trial_no_domain'],
      ['VALIDATION:provider_error', 'provider_error'],
      ['VALIDATION:rate_limited', 'rate_limited'],
      ['VALIDATION:domain_not_verified', 'domain_not_verified'],
      ['VALIDATION:invalid_local_part', 'invalid_local_part'],
      ['VALIDATION:invalid_display_name', 'invalid_display_name'],
      ['VALIDATION:invalid_address', 'invalid_address'],
      ['VALIDATION:invalid_id', 'invalid_id'],
      ['VALIDATION:id_taken', 'id_taken'],
      ['VALIDATION:invalid_cursor', 'invalid_cursor'],
    ],
  },
  {
    name: 'connections',
    map: CONNECTION_PROBLEMS,
    fallback: 'generic',
    keyOf: connectionProblem,
    texts: en.connectors.errors,
    cases: [
      ['CONFLICT', 'conflict'],
      ['CONFLICT:version', 'conflict'],
      ['NOT_FOUND', 'notFound'],
      ['FORBIDDEN', 'forbidden'],
      ['VALIDATION:required', 'required'],
      ['VALIDATION:invalid', 'invalid'],
      ['VALIDATION:invalid_json', 'invalid_json'],
      ['VALIDATION:invalid_setting', 'invalid_setting'],
      ['VALIDATION:unknown_connector', 'unknown_connector'],
      ['VALIDATION:connector_off', 'connector_off'],
      ['VALIDATION:key_taken', 'key_taken'],
      ['VALIDATION:host', 'host'],
      ['VALIDATION:unknown_secret', 'unknown_secret'],
      ['VALIDATION:secret_too_long', 'secret_too_long'],
      ['VALIDATION:secret_invalid', 'secret_invalid'],
      ['VALIDATION:secrets_unavailable', 'secrets_unavailable'],
      ['VALIDATION:secrets_required', 'secrets_required'],
      ['VALIDATION:rate_limited', 'rate_limited'],
      ['VALIDATION:invalid_cursor', 'invalid_cursor'],
    ],
  },
];

/** The answer of the API that `CODE`, `CODE:reason` or `VALIDATION:issue` stands for. */
function refusal(name: string) {
  const [code, detail] = name.split(':');
  if (detail === undefined) return { code };
  return code === 'VALIDATION'
    ? { code, data: { issues: [{ path: 'field', code: detail }] } }
    : { code, data: { reason: detail } };
}

const textAt = (texts: unknown, key: string): unknown =>
  key.split('.').reduce<unknown>((at, part) => (at as Record<string, unknown>)?.[part], texts);

describe.each(PAGES)('the refusals of $name', ({ map, fallback, keyOf, texts, cases }) => {
  it.each(cases)('%s says %s', (name, key) => {
    expect(keyOf(refusal(name))).toBe(key);
  });

  it('says the general sentence to anything else', () => {
    for (const error of [
      null,
      undefined,
      new Error('x'),
      { code: 'TEAPOT' },
      { code: 'VALIDATION' },
      refusal('VALIDATION:surprise'),
    ]) {
      expect(keyOf(error)).toBe(fallback);
    }
  });

  it('has a case for every line of its map, and a text for every key', () => {
    const named = cases.map(([name]) => name);
    expect(Object.keys(map).filter((line) => !named.includes(line))).toEqual([]);
    for (const key of [...Object.values(map), fallback]) {
      expect(textAt(texts, key), key).toEqual(expect.stringMatching(/\S/));
    }
  });
});

describe('what a page keeps beside the key', () => {
  it('members: the seats of the answer, 0 when it names none', () => {
    const seats = (data?: unknown) => memberProblem({ code: 'SEAT_LIMIT', data });
    expect(seats({ used: 5, limit: 5 })).toEqual({
      key: 'seatLimit',
      values: { used: 5, limit: 5 },
    });
    expect(seats({ used: 5 })).toEqual({ key: 'seatLimit', values: { used: 5, limit: 0 } });
    expect(seats()).toEqual({ key: 'seatLimit', values: { used: 0, limit: 0 } });
  });

  it('email: only a stale version is stale', () => {
    expect(isStale(refusal('CONFLICT:stale_version'))).toBe(true);
    expect(isStale(refusal('CONFLICT:domain_taken'))).toBe(false);
    expect(isStale(refusal('CONFLICT'))).toBe(false);
    expect(isStale(null)).toBe(false);
  });

  it('connections: a line for every text that is one of an issue', () => {
    const whole = ['generic', 'conflict', 'notFound', 'forbidden'];
    const issues = Object.keys(en.connectors.errors).filter((key) => !whole.includes(key));
    expect(
      issues.filter((code) => connectionProblem(refusal(`VALIDATION:${code}`)) !== code),
    ).toEqual([]);
  });

  it('shows the first of several issues that has a text', () => {
    const issues = [
      { path: 'a', code: 'surprise' },
      { path: 'b', code: 'invalid_address' },
    ];
    expect(emailProblem({ code: 'VALIDATION', data: { issues } })).toBe('invalid_address');
  });
});
