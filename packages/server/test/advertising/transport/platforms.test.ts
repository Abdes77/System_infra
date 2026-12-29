// The platform table of the advertising transport and `platformAvailable` (autobuild/SPEC.md
// Q41.405, Q41.406, Q41.418, step TADHS05): no database, no network.
import { readFileSync } from 'node:fs';
import { FEATURE_KEYS } from '@erp/config';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
  platformAvailable,
} from '../../../src/advertising/transport/platforms.ts';
import type { AdsPlatform } from '../../../src/advertising/transport/wire-types.ts';
import { getConnector } from '../../../src/connectors/index.ts';
import { OAUTH_DIALECTS } from '../../../src/connectors/oauth/dialects.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

/** Written from the spec, not from the code under test. */
const NEEDS: Readonly<Record<BuiltAdsPlatform, string[]>> = {
  google: ['OAUTH_GOOGLE_ADS_ID', 'OAUTH_GOOGLE_ADS_SECRET'],
  meta: ['OAUTH_META_ADS_ID', 'OAUTH_META_ADS_SECRET', 'ADS_META_CONFIG_ID'],
  microsoft: [
    'OAUTH_MICROSOFT_ADS_ID',
    'OAUTH_MICROSOFT_ADS_SECRET',
    'ADS_MICROSOFT_DEVELOPER_TOKEN',
  ],
  tiktok: ['OAUTH_TIKTOK_ADS_ID', 'OAUTH_TIKTOK_ADS_SECRET'],
  linkedin: ['OAUTH_LINKEDIN_ADS_ID', 'OAUTH_LINKEDIN_ADS_SECRET'],
};
const PLATFORMS = Object.keys(NEEDS) as BuiltAdsPlatform[];
const ALL_NAMES = PLATFORMS.flatMap((p) => NEEDS[p]);
const value = (name: string) => `value-of-${name.toLowerCase()}-never-shown`;

describe('ADS_PLATFORMS', () => {
  it('holds each platform with its connector, feature, variables and hosts', () => {
    const table = (platform: BuiltAdsPlatform, hosts: string[]) => ({
      connector: `${platform}_ads`,
      feature: `advertising.${platform}`,
      env: NEEDS[platform],
      hosts,
    });
    expect(ADS_PLATFORMS).toStrictEqual({
      google: table('google', ['googleads.googleapis.com', 'datamanager.googleapis.com']),
      meta: table('meta', ['graph.facebook.com']),
      microsoft: table('microsoft', [
        'campaign.api.bingads.microsoft.com',
        'reporting.api.bingads.microsoft.com',
        'clientcenter.api.bingads.microsoft.com',
        '*.blob.core.windows.net',
      ]),
      tiktok: table('tiktok', ['business-api.tiktok.com']),
      linkedin: table('linkedin', ['api.linkedin.com', 'www.linkedin.com']),
    });
  });

  it('is frozen, with every entry and every list', () => {
    expect(Object.isFrozen(ADS_PLATFORMS)).toBe(true);
    for (const facts of Object.values(ADS_PLATFORMS)) {
      expect(Object.isFrozen(facts)).toBe(true);
      expect(Object.isFrozen(facts.env)).toBe(true);
      expect(Object.isFrozen(facts.hosts)).toBe(true);
    }
  });

  it.each(PLATFORMS)('%s agrees with its connector and dialect', (platform) => {
    const facts = ADS_PLATFORMS[platform];
    const def = getConnector(facts.connector);
    expect(def?.feature).toBe(facts.feature);
    expect(FEATURE_KEYS).toContain(facts.feature);
    for (const name of [
      def?.oauth?.clientIdEnv,
      def?.oauth?.clientSecretEnv,
      ...Object.values(OAUTH_DIALECTS[facts.connector]?.paramsFromEnv ?? {}),
    ]) {
      expect(facts.env).toContain(name);
    }
    // The API host of the connector is a host of the platform; a download host is no API host.
    const fixed = def !== undefined && 'fixed' in def.hosts ? def.hosts.fixed : [];
    expect(facts.hosts).toContain(fixed[0]);
    for (const host of facts.hosts) {
      if (!host.startsWith('*.')) expect(fixed).toContain(host);
    }
  });

  it('every variable and the two keys of the manager credential are in .env.example, empty', () => {
    const lines = readFileSync('.env.example', 'utf8').split('\n');
    for (const name of [...ALL_NAMES, 'ADS_MANAGER_PUBLIC_KEY', 'ADS_MANAGER_PRIVATE_KEY']) {
      const at = lines.indexOf(`${name}=`);
      expect(at, name).toBeGreaterThan(0);
      expect(lines[at - 1], name).toMatch(/^# (client|admin): .+\.$/);
      expect(lines.filter((line) => line.startsWith(`${name}=`))).toHaveLength(1);
    }
  });
});

describe('platformAvailable', () => {
  beforeEach(() => {
    for (const name of ALL_NAMES) vi.stubEnv(name, value(name));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(PLATFORMS)('%s is available with all its variables', (platform) => {
    expect(platformAvailable(platform)).toStrictEqual({ ok: true });
  });

  it.each(PLATFORMS.flatMap((p) => NEEDS[p].map((name) => [p, name] as const)))(
    '%s without %s names it and no value',
    (platform, name) => {
      for (const without of [undefined, '', ' \t\n']) {
        vi.stubEnv(name, without);
        expect(platformAvailable(platform)).toStrictEqual({ ok: false, reason: name });
        for (const other of PLATFORMS.filter((p) => p !== platform)) {
          expect(platformAvailable(other)).toStrictEqual({ ok: true });
        }
      }
      vi.stubEnv(name, value(name));
      expect(platformAvailable(platform)).toStrictEqual({ ok: true });
    },
  );

  it.each(PLATFORMS)('%s with nothing set names every variable and nothing else', (platform) => {
    for (const name of ALL_NAMES) vi.stubEnv(name, undefined);
    expect(platformAvailable(platform)).toStrictEqual({
      ok: false,
      reason: NEEDS[platform].join(', '),
    });
  });

  it.each(['amazon', 'constructor', '__proto__', 'toString', ''])('%j is not built', (platform) => {
    expect(platformAvailable(platform as AdsPlatform)).toStrictEqual({
      ok: false,
      reason: 'not_built',
    });
  });
});
