// The registry: the built-in connectors (http, slack, since TINB2S03 whatsapp_cloud and
// meta_messaging, and the advertising ones), what defineConnector refuses at load, hostOf,
// policyFor (port 443 only), settingIssues, and the package export for server-admin.
import { readFileSync } from 'node:fs';
import { FEATURE_KEYS } from '@erp/config';
import { describe, expect, it } from 'vitest';
import {
  type ConnectorDef,
  connectorTypes,
  defineConnector,
  getConnector,
  hostOf,
  http,
  OAUTH_SECRET_NAMES,
  oauthUsable,
  policyFor,
  settingIssues,
  slack,
} from '../../src/connectors/index.ts';
import * as published from '../../src/connectors/types/index.ts';

/** The connectors written for a tenant's own secrets, which have no sign-in. */
const WITHOUT_OAUTH = ['http', 'slack', 'calendly', 'whatsapp_cloud', 'meta_messaging'];
/** The advertising connectors (autobuild/SPEC.md Q41.405): a sign-in and no operation. */
const ADS = ['google_ads', 'meta_ads', 'microsoft_ads', 'tiktok_ads', 'linkedin_ads'];
/** Every built-in connector, in registration order. */
const KEYS = [...WITHOUT_OAUTH, ...ADS];

const op = {
  key: 'go',
  labelKey: 'connectors:x.go',
  input: [],
  output: [],
  build: () => ({ method: 'GET' as const, url: 'https://x.example.com/' }),
  read: () => ({}),
};
const def = (over: Partial<ConnectorDef>): ConnectorDef => ({
  key: 'probe',
  feature: 'connectors.http',
  nameKey: 'connectors:probe.name',
  hosts: { fixed: ['x.example.com'] },
  settings: [],
  secrets: [],
  operations: [op],
  ...over,
});

describe('registry', () => {
  it('holds http, slack, calendly, whatsapp_cloud and meta_messaging, each with a known feature key, and the connector keys exist', () => {
    expect(connectorTypes().map((c) => c.key)).toEqual(KEYS);
    expect(getConnector('http')).toBe(http);
    expect(getConnector('slack')).toBe(slack);
    expect(getConnector('nope')).toBeUndefined();
    for (const key of [
      'connectors.core',
      'connectors.http',
      'connectors.slack',
      'inbox.whatsapp',
      'inbox.meta',
    ]) {
      expect(FEATURE_KEYS).toContain(key);
    }
    for (const c of connectorTypes()) expect(FEATURE_KEYS, c.key).toContain(c.feature);
  });

  it('refuses a duplicate key, an unknown feature key and an operation without build', () => {
    expect(() => defineConnector(def({ key: 'http' }))).toThrow(/duplicate key http/);
    expect(() => defineConnector(def({ key: 'probe1', feature: 'nope' as never }))).toThrow(
      /unknown feature key/,
    );
    expect(() =>
      defineConnector(def({ key: 'probe2', operations: [{ ...op, build: undefined as never }] })),
    ).toThrow(/has no build/);
    expect(() =>
      defineConnector(def({ key: 'probe3', test: { operation: 'missing', input: {} } })),
    ).toThrow(/tests a missing operation/);
    expect(() =>
      defineConnector(def({ key: 'probe4', operations: [{ ...op, readError: 'x' as never }] })),
    ).toThrow(/readError that is no function/);
    expect(() =>
      defineConnector(def({ key: 'probe5', operations: [{ ...op, raw: false as never }] })),
    ).toThrow(/raw that is not true/);
    expect(connectorTypes().map((c) => c.key)).toEqual(KEYS);
  });

  it('http, slack and calendly have no oauth and keep clear of the platform OAuth secret names', () => {
    for (const key of WITHOUT_OAUTH) {
      const c = getConnector(key) as ConnectorDef;
      expect(c.oauth, key).toBeUndefined();
      expect(oauthUsable(c, [c.feature])).toBe(true);
      expect(oauthUsable(c, ['connectors.oauth'])).toBe(false);
      for (const s of c.secrets) expect(OAUTH_SECRET_NAMES).not.toContain(s.name);
    }
    expect(FEATURE_KEYS).toContain('connectors.oauth');
  });

  it('each advertising connector has oauth, is unusable without connectors.oauth, no operations', () => {
    for (const key of ADS) {
      const c = getConnector(key) as ConnectorDef;
      expect(c.oauth, key).toBeDefined();
      expect(oauthUsable(c, [c.feature]), key).toBe(false);
      expect(oauthUsable(c, ['connectors.oauth']), key).toBe(false);
      expect(oauthUsable(c, [c.feature, 'connectors.oauth']), key).toBe(true);
      expect(c.operations, key).toEqual([]);
      expect(c.test, key).toBeUndefined();
      expect(c.secrets, key).toEqual([]);
    }
  });

  it('refuses a platform OAuth secret name and an oauth member on a host from a setting', () => {
    expect(() =>
      defineConnector(
        def({ key: 'probe6', secrets: [{ name: 'oauthAccessToken', labelKey: 'connectors:x.s' }] }),
      ),
    ).toThrow(/declares the platform secret oauthAccessToken/);
    expect(() =>
      defineConnector(
        def({
          key: 'probe7',
          hosts: { fromSetting: 'baseUrl' },
          settings: [{ name: 'baseUrl', type: 'url', labelKey: 'connectors:x.base' }],
          oauth: {
            flow: 'client_credentials',
            tokenUrl: 'https://x.example.com/token',
            scopes: [],
            clientIdEnv: 'OAUTH_PROBE_ID',
            clientSecretEnv: 'OAUTH_PROBE_SECRET',
          },
        }),
      ),
    ).toThrow(/oauth needs fixed hosts/);
    expect(connectorTypes().map((c) => c.key)).toEqual(KEYS);
  });

  it('labels are catalog keys of the connectors namespace present in the client catalog', () => {
    const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as Record<
      string,
      unknown
    >;
    const has = (key: string) => {
      const [ns, rest] = key.split(':');
      let node: unknown = en[ns ?? ''];
      for (const part of (rest ?? '').split('.')) {
        node = (node as Record<string, unknown> | undefined)?.[part];
      }
      return typeof node === 'string';
    };
    for (const c of connectorTypes()) {
      const keys = [
        c.nameKey,
        ...c.settings.map((s) => s.labelKey),
        ...c.secrets.map((s) => s.labelKey),
        ...c.operations.flatMap((o) => [o.labelKey, ...o.input.map((i) => i.labelKey)]),
      ];
      for (const key of keys) {
        expect(key.startsWith('connectors:')).toBe(true);
        expect(has(key), key).toBe(true);
      }
    }
  });

  it('hostOf and policyFor: the fixed host or the host of baseUrl, port 443 only', () => {
    expect(hostOf(slack, {})).toBe('hooks.slack.com');
    expect(hostOf(http, { baseUrl: 'https://API.Example.COM./v1' })).toBe('api.example.com');
    expect(policyFor(http, { baseUrl: 'https://api.example.com:8443/v1' })).toEqual({
      hosts: ['api.example.com'],
      ports: [443],
    });
    for (const c of connectorTypes()) {
      const settings = c.key === 'http' ? { baseUrl: 'https://a.example.com', auth: 'none' } : {};
      expect(policyFor(c, settings).ports).toEqual([443]);
    }
    expect(() => hostOf(http, { baseUrl: 'not a url' })).toThrow();
  });

  it('settingIssues: required fields, types, choice options, max, requiredWhen, unknown names', () => {
    expect(settingIssues(http, { baseUrl: 'https://a.example.com/v1', auth: 'bearer' })).toEqual(
      [],
    );
    expect(settingIssues(http, {})).toEqual([
      { path: 'settings.baseUrl', code: 'invalid_setting' },
      { path: 'settings.auth', code: 'invalid_setting' },
    ]);
    const paths = (s: Record<string, unknown>) =>
      settingIssues(http, s as never).map((i) => i.path);
    expect(paths({ baseUrl: 'http://a.example.com', auth: 'none' })).toEqual(['settings.baseUrl']);
    expect(paths({ baseUrl: 'https://u:p@a.example.com', auth: 'none' })).toEqual([
      'settings.baseUrl',
    ]);
    expect(paths({ baseUrl: 'https://a.example.com/?q=1', auth: 'none' })).toEqual([
      'settings.baseUrl',
    ]);
    expect(paths({ baseUrl: `https://a.example.com/${'x'.repeat(2100)}`, auth: 'none' })).toEqual([
      'settings.baseUrl',
    ]);
    expect(paths({ baseUrl: 42, auth: 'none' })).toEqual(['settings.baseUrl']);
    expect(paths({ baseUrl: 'https://a.example.com', auth: 'oauth' })).toEqual(['settings.auth']);
    expect(paths({ baseUrl: 'https://a.example.com', auth: 'header' })).toEqual([
      'settings.authHeader',
    ]);
    expect(
      paths({ baseUrl: 'https://a.example.com', auth: 'header', authHeader: 'x key' }),
    ).toEqual(['settings.authHeader']);
    expect(
      paths({ baseUrl: 'https://a.example.com', auth: 'header', authHeader: 'X-Api-Key' }),
    ).toEqual([]);
    expect(paths({ baseUrl: 'https://a.example.com', auth: 'none', extra: 1 })).toEqual([
      'settings.extra',
    ]);
    expect(settingIssues(slack, {})).toEqual([]);
  });

  it('the package export registers the connectors and holds no secret, call, store or adapter code', () => {
    expect(published.connectorTypes().map((c) => c.key)).toEqual(KEYS);
    expect(published.getConnector('slack')).toBe(slack);
    const pkg = JSON.parse(readFileSync('packages/server/package.json', 'utf8')) as {
      exports: Record<string, string>;
    };
    expect(pkg.exports['./connectors/registry']).toBe('./src/connectors/types/index.ts');
    const dir = 'packages/server/src/connectors';
    for (const file of [
      'types/index.ts',
      'types/http.ts',
      'types/slack.ts',
      'types/whatsapp-cloud.ts',
      'types/meta-messaging.ts',
      'types/google-ads.ts',
      'types/meta-ads.ts',
      'types/microsoft-ads.ts',
      'types/tiktok-ads.ts',
      'types/linkedin-ads.ts',
      'registry.ts',
      'text.ts',
    ]) {
      const text = readFileSync(`${dir}/${file}`, 'utf8');
      expect(text, file).not.toMatch(/from '[^']*(secret-box|call|store|adapters)[^']*'/);
    }
  });
});
