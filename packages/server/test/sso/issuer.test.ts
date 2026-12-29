// `src/sso/issuer.ts`: whose people can have an account behind an issuer, as a table, and Google's `hd`.
import { describe, expect, it } from 'vitest';
import { isAccountOf, issuerKind, type OidcIssuerKind } from '../../src/sso/issuer.ts';

const PERSONAL = '9188040d-6c67-4c5b-b112-36a304b66dad';
const DIRECTORY = '0b5e1c1e-4f0a-4d0b-9f53-0d6b1c2f7a11';
const MICROSOFT = 'https://login.microsoftonline.com';
const verifiedDomains = ['corp.test', 'second.test'];

const table: [string, OidcIssuerKind][] = [
  ['https://accounts.google.com', 'google'],
  ['https://accounts.google.com/', 'google'],
  ['https://ACCOUNTS.google.com', 'google'],
  ['https://accounts.google.com.', 'google'],
  // Microsoft's addresses that are open to everybody.
  [`${MICROSOFT}/${PERSONAL}/v2.0`, 'shared'],
  [`${MICROSOFT}/${PERSONAL.toUpperCase()}/v2.0`, 'shared'],
  [`${MICROSOFT}/consumers/v2.0`, 'shared'],
  [`${MICROSOFT}/Common/v2.0`, 'shared'],
  [`${MICROSOFT}/organizations/v2.0`, 'shared'],
  [`${MICROSOFT}/{tenantid}/v2.0`, 'shared'],
  [`https://sts.windows.net/${PERSONAL}/`, 'shared'],
  ['https://appleid.apple.com', 'shared'],
  ['https://gitlab.com', 'shared'],
  ['https://gitlab.com/', 'shared'],
  // One organisation of its own.
  [`${MICROSOFT}/${DIRECTORY}/v2.0`, 'own'],
  [`${MICROSOFT}/${DIRECTORY.toUpperCase()}/v2.0/`, 'own'],
  ['https://acme.okta.com', 'own'],
  ['https://acme.okta.com/oauth2/default', 'own'],
  ['https://acme.oktapreview.com', 'own'],
  ['https://acme.okta-emea.com', 'own'],
  // On a host of the workspace.
  ['https://corp.test', 'own'],
  ['https://id.corp.test/realms/staff', 'own'],
  ['https://a.b.SECOND.test', 'own'],
  // Anything else says nothing of itself.
  ['https://acme.eu.auth0.com/', 'unknown'],
  [`${MICROSOFT}/acme.onmicrosoft.com/v2.0`, 'unknown'],
  [`${MICROSOFT}/${DIRECTORY}`, 'unknown'],
  [`${MICROSOFT}/x/${DIRECTORY}/v2.0`, 'unknown'],
  [`${MICROSOFT}.evil.test/${DIRECTORY}/v2.0`, 'unknown'],
  [`https://sts.windows.net/${DIRECTORY}/`, 'unknown'],
  ['https://okta.com', 'unknown'],
  ['https://a.b.okta.com', 'unknown'],
  ['https://evil-okta.com', 'unknown'],
  ['https://acme.okta.com.evil.test', 'unknown'],
  ['https://evil.test/acme.okta.com', 'unknown'],
  ['https://xcorp.test', 'unknown'],
  ['https://corp.test.evil.test', 'unknown'],
  ['https://evil.test/corp.test', 'unknown'],
  ['https://accounts.google.com.evil.test', 'unknown'],
  ['https://google.com', 'unknown'],
  ['https://gitlab.acme.test', 'unknown'],
  ['no address', 'unknown'],
  ['', 'unknown'],
];

describe('issuerKind', () => {
  it.each(table)('%s: %s', (issuer, kind) => {
    expect(issuerKind(issuer, { verifiedDomains })).toBe(kind);
  });

  it('the statement makes an own issuer of an unknown one and of nothing else', () => {
    for (const [issuer, kind] of table) {
      expect(issuerKind(issuer, { verifiedDomains, companyOnly: true }), issuer).toBe(
        kind === 'unknown' ? 'own' : kind,
      );
    }
  });

  it('a shared issuer stays one where the workspace has verified its domain', () => {
    const of = (issuer: string, domain: string) =>
      issuerKind(issuer, { verifiedDomains: [domain], companyOnly: true });
    expect(of('https://accounts.google.com', 'google.com')).toBe('google');
    expect(of('https://gitlab.com', 'gitlab.com')).toBe('shared');
    expect(of(`${MICROSOFT}/consumers/v2.0`, 'microsoftonline.com')).toBe('shared');
  });
});

describe('isAccountOf', () => {
  it('only a verified domain itself, in any letter case', () => {
    for (const hd of ['corp.test', 'CORP.test', 'second.test']) {
      expect(isAccountOf(hd, verifiedDomains), hd).toBe(true);
    }
    for (const hd of [
      undefined,
      null,
      true,
      '',
      ['corp.test'],
      'sub.corp.test',
      'xcorp.test',
      'corp.test.',
      ' corp.test',
      'other.test@corp.test',
    ]) {
      expect(isAccountOf(hd, verifiedDomains), String(hd)).toBe(false);
    }
    // The Kelvin sign is a `k` in lower case.
    expect(isAccountOf('\u212Aelvin.test', ['kelvin.test'])).toBe(false);
  });
});
