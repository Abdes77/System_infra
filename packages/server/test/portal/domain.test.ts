// The portal's addresses (T20AS02, docs/design/part-20.md 2.3, 4.2, 4.9): `PORTAL_DOMAIN` and its
// default, the production refusal, the one-label rule of `portalLabelOf` and the links of
// `portalHostFor` and `portalUrlFor`. Pure: no database, every setting stubbed per case.
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  PORTAL_DOMAIN_INVALID,
  portalDomain,
  portalDomainProblem,
  portalHostFor,
  portalLabelOf,
  portalUrlFor,
} from '../../src/portal/domain.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** The domain settings of one case; every other variable keeps the suite's value. */
function settings(env: {
  app?: string;
  tenant?: string;
  portal?: string;
  appEnv?: string;
  vercelEnv?: string;
}): void {
  vi.stubEnv('APP_DOMAIN', env.app ?? 'erp.example');
  vi.stubEnv('TENANT_DOMAIN', env.tenant ?? 'ws.example');
  vi.stubEnv('PORTAL_DOMAIN', env.portal ?? '');
  vi.stubEnv('APP_ENV', env.appEnv ?? 'development');
  vi.stubEnv('VERCEL_ENV', env.vercelEnv ?? '');
  vi.stubEnv('DEPLOY_MODE', '');
}

describe('portalDomain', () => {
  it('is portal.<tenant domain> when PORTAL_DOMAIN is unset or blank', () => {
    settings({});
    expect(portalDomain()).toBe('portal.ws.example');
    settings({ portal: '   ' });
    expect(portalDomain()).toBe('portal.ws.example');
    settings({ tenant: ' WS.Example.:8443 ' });
    expect(portalDomain()).toBe('portal.ws.example');
  });

  it('follows APP_DOMAIN when TENANT_DOMAIN is unset, and is empty when both are', () => {
    settings({ tenant: '' });
    expect(portalDomain()).toBe('portal.erp.example');
    settings({ tenant: '', app: '' });
    expect(portalDomain()).toBe('');
  });

  it('reads a set PORTAL_DOMAIN trimmed, in lower case, without a port or a trailing dot', () => {
    settings({ portal: ' Clients.Example:3002 ' });
    expect(portalDomain()).toBe('clients.example');
    settings({ portal: 'clients.example.' });
    expect(portalDomain()).toBe('clients.example');
    settings({ portal: 'portal.localhost:3002' });
    expect(portalDomain()).toBe('portal.localhost');
  });
});

describe('portalLabelOf', () => {
  it('takes exactly one label before the portal domain', () => {
    settings({});
    expect(portalLabelOf('acme.portal.ws.example')).toBe('acme');
    expect(portalLabelOf('acme-2.portal.ws.example')).toBe('acme-2');
    expect(portalLabelOf('42.portal.ws.example')).toBe('42');
  });

  it('ignores case, a port and one trailing dot', () => {
    settings({});
    expect(portalLabelOf('ACME.Portal.WS.example')).toBe('acme');
    expect(portalLabelOf('acme.portal.ws.example:8443')).toBe('acme');
    expect(portalLabelOf('acme.portal.ws.example.')).toBe('acme');
    expect(portalLabelOf('acme.portal.ws.example.:8443')).toBe('acme');
  });

  it('refuses two trailing dots, two labels, an empty label and the domain itself', () => {
    settings({});
    expect(portalLabelOf('acme.portal.ws.example..')).toBeNull();
    expect(portalLabelOf('a.acme.portal.ws.example')).toBeNull();
    expect(portalLabelOf('.portal.ws.example')).toBeNull();
    expect(portalLabelOf('portal.ws.example')).toBeNull();
    expect(portalLabelOf('portal.ws.example.')).toBeNull();
    expect(portalLabelOf('')).toBeNull();
  });

  it('refuses another domain, a workspace host and a look-alike suffix', () => {
    settings({});
    expect(portalLabelOf('acme.ws.example')).toBeNull();
    expect(portalLabelOf('app.erp.example')).toBeNull();
    expect(portalLabelOf('acme.evilportal.ws.example')).toBeNull();
    expect(portalLabelOf('acme.portal.ws.example.evil')).toBeNull();
    expect(portalLabelOf('acmeportal.ws.example')).toBeNull();
  });

  it('takes a punycode label as an ordinary label and refuses characters outside the alphabet', () => {
    settings({});
    expect(portalLabelOf('xn--mnchen-3ya.portal.ws.example')).toBe('xn--mnchen-3ya');
    // WHATWG URL turns a Unicode host into punycode before it reaches the stage.
    expect(portalLabelOf(new URL('https://münchen.portal.ws.example/').hostname)).toBe(
      'xn--mnchen-3ya',
    );
    for (const bad of ['münchen', 'a_b', 'a b', 'a*b', 'a%2eb', 'a/b', 'a@b', 'a:b']) {
      expect(portalLabelOf(`${bad}.portal.ws.example`), bad).toBeNull();
    }
    expect(portalLabelOf(`${'a'.repeat(64)}.portal.ws.example`)).toBeNull();
    expect(portalLabelOf(`${'a'.repeat(63)}.portal.ws.example`)).toBe('a'.repeat(63));
  });

  it('follows a set PORTAL_DOMAIN, and finds nothing without a portal domain', () => {
    settings({ portal: 'clients.example' });
    expect(portalLabelOf('acme.clients.example')).toBe('acme');
    expect(portalLabelOf('acme.portal.ws.example')).toBeNull();
    settings({ tenant: '', app: '' });
    expect(portalDomain()).toBe('');
    expect(portalLabelOf('acme')).toBeNull();
    expect(portalLabelOf('acme.')).toBeNull();
    expect(portalLabelOf('.')).toBeNull();
  });
});

describe('portalDomainProblem', () => {
  it('names its reason', () => {
    expect(PORTAL_DOMAIN_INVALID).toBe('portal-domain-invalid');
  });

  it('passes any setting outside production', () => {
    for (const portal of ['https://x.example', 'erp.example', 'ws.example', 'p.erp.example']) {
      settings({ portal, appEnv: 'development' });
      expect(portalDomainProblem(), portal).toBeNull();
    }
    settings({ portal: 'erp.example', appEnv: '' });
    expect(portalDomainProblem()).toBeNull();
  });

  it('passes the default and every fit value in production', () => {
    for (const vercelEnv of ['', 'production']) {
      settings({ appEnv: 'production', vercelEnv });
      expect(portalDomainProblem()).toBeNull();
      for (const portal of ['clients.example', 'portal.ws.example', 'a.b.ws.example']) {
        settings({ appEnv: 'production', vercelEnv, portal });
        expect(portalDomainProblem(), portal).toBeNull();
      }
    }
  });

  it('refuses a value that is not a hostname', () => {
    for (const portal of [
      'https://clients.example',
      'clients.example/x',
      '*.clients.example',
      'a..b',
      '-a.example',
      'a_b.example',
    ]) {
      settings({ appEnv: 'production', portal });
      expect(portalDomainProblem(), portal).toBe('PORTAL_DOMAIN is not a hostname');
    }
  });

  it('refuses APP_DOMAIN and the tenant domain themselves', () => {
    settings({ appEnv: 'production', portal: 'ERP.example' });
    expect(portalDomainProblem()).toBe('PORTAL_DOMAIN equals APP_DOMAIN');
    settings({ appEnv: 'production', portal: 'ws.example:443' });
    expect(portalDomainProblem()).toBe('PORTAL_DOMAIN equals TENANT_DOMAIN');
    settings({ appEnv: 'production', tenant: '', portal: 'erp.example' });
    expect(portalDomainProblem()).toBe('PORTAL_DOMAIN equals APP_DOMAIN');
  });

  it('refuses a value at or under APP_DOMAIN unless it lies under the tenant domain', () => {
    settings({ appEnv: 'production', portal: 'portal.erp.example' });
    expect(portalDomainProblem()).toBe(
      'PORTAL_DOMAIN lies under APP_DOMAIN and not under TENANT_DOMAIN',
    );
    settings({ appEnv: 'production', portal: 'a.b.erp.example' });
    expect(portalDomainProblem()).toBe(
      'PORTAL_DOMAIN lies under APP_DOMAIN and not under TENANT_DOMAIN',
    );
    // The tenant domain inside APP_DOMAIN (refused itself by domainSettingsProblem): the
    // exception holds for a portal domain under the tenant domain.
    settings({ appEnv: 'production', tenant: 'ws.erp.example', portal: 'portal.ws.erp.example' });
    expect(portalDomainProblem()).toBeNull();
  });

  it('refuses a value APP_DOMAIN or the tenant domain lies under', () => {
    settings({ appEnv: 'production', app: 'erp.example', tenant: 'ws.other', portal: 'example' });
    expect(portalDomainProblem()).toBe('APP_DOMAIN or TENANT_DOMAIN lies under PORTAL_DOMAIN');
    settings({ appEnv: 'production', tenant: 'ws.other', portal: 'other' });
    expect(portalDomainProblem()).toBe('APP_DOMAIN or TENANT_DOMAIN lies under PORTAL_DOMAIN');
  });

  it('applies on the host production deployment and with APP_ENV in any case', () => {
    settings({ appEnv: 'development', vercelEnv: 'production', portal: 'erp.example' });
    expect(portalDomainProblem()).toBe('PORTAL_DOMAIN equals APP_DOMAIN');
    settings({ appEnv: ' Production ', portal: 'erp.example' });
    expect(portalDomainProblem()).toBe('PORTAL_DOMAIN equals APP_DOMAIN');
  });
});

describe('portalHostFor and portalUrlFor', () => {
  it('builds the portal host of a workspace name', () => {
    settings({});
    expect(portalHostFor('acme')).toBe('acme.portal.ws.example');
    expect(portalHostFor(' ACME ')).toBe('acme.portal.ws.example');
    for (const bad of ['', 'a.b', 'a/b', 'a:1', 'münchen']) {
      expect(() => portalHostFor(bad), bad).toThrow(TypeError);
    }
    settings({ tenant: '', app: '' });
    expect(() => portalHostFor('acme')).toThrow('no portal domain');
  });

  it('uses https and no port on a public domain', () => {
    settings({});
    expect(portalUrlFor('acme', '/signin')).toBe('https://acme.portal.ws.example/signin');
    settings({ portal: 'clients.example' });
    expect(portalUrlFor('acme', '/')).toBe('https://acme.clients.example/');
    settings({ portal: 'clients.example:8443' });
    expect(portalUrlFor('acme', '/x?y=1#z')).toBe('https://acme.clients.example:8443/x?y=1#z');
  });

  it('uses http on localhost names and keeps the port of PORTAL_DOMAIN', () => {
    settings({ portal: 'portal.localhost:3002' });
    expect(portalUrlFor('acme', '/signin')).toBe('http://acme.portal.localhost:3002/signin');
    settings({ portal: 'localhost:3002' });
    expect(portalUrlFor('acme', '/')).toBe('http://acme.localhost:3002/');
    settings({ tenant: 'ws.localhost:3000' });
    // The default takes no port: the tenant domain's port belongs to the member app.
    expect(portalUrlFor('acme', '/')).toBe('http://acme.portal.ws.localhost/');
    settings({ portal: 'notlocalhost' });
    expect(portalUrlFor('acme', '/')).toBe('https://acme.notlocalhost/');
  });

  it('refuses a path that does not start with a single slash', () => {
    settings({});
    for (const path of ['', 'signin', '//evil.example/x', 'https://evil.example/']) {
      expect(() => portalUrlFor('acme', path), path).toThrow(TypeError);
    }
  });
});
