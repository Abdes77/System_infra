// @vitest-environment node
// Contract section 15, "Two seams for tests": a seam replaces what the running server uses, so it is shut
// twice. It throws unless APP_ENV is `test`, here in a process of its own, and no source file calls it.
// `setSendObserverForTests` of `core/send.ts` joins the list with TADSS10b.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  adsBinding,
  markWrapped,
  registerAdsBinding,
  setAdsBindingForTests,
} from '../../src/advertising/binding.ts';
import { ADVERTISING, aBinding, filesNaming, type Source, serverSources } from './binding-setup.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

afterEach(() => setAdsBindingForTests('google', null));

describe('setAdsBindingForTests, with APP_ENV=test', () => {
  it('replaces and removes what is registered, wrapped or not', () => {
    const wrapped = aBinding();
    markWrapped(wrapped, aBinding());
    registerAdsBinding(wrapped);
    const bare = aBinding();
    setAdsBindingForTests('google', bare);
    expect(adsBinding('google')).toBe(bare);
    setAdsBindingForTests('google', wrapped);
    expect(adsBinding('google')).toBe(wrapped);
    setAdsBindingForTests('google', null);
    expect(adsBinding('google')).toBeNull();
    expect(adsBinding('meta')).toBeNull();
  });
});

describe('setAdsBindingForTests, in a running server', () => {
  const said: Record<string, unknown> = {};
  /** Started once: a child that loads TypeScript takes seconds on a busy machine. */
  beforeAll(async () => {
    const binding = new URL('../../src/advertising/binding.ts', import.meta.url).href;
    const code = `
      const { adsBinding, setAdsBindingForTests } = await import('${binding}');
      const said = {};
      for (const env of ['production', 'preview', 'local', '', undefined]) {
        if (env === undefined) delete process.env.APP_ENV;
        else process.env.APP_ENV = env;
        try {
          setAdsBindingForTests('google', { platform: 'google' });
          said[String(env)] = 'open';
        } catch (error) {
          said[String(env)] = error.message;
        }
      }
      console.log(JSON.stringify({ said, held: adsBinding('google') }));`;
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', code],
      { env: { ...process.env, APP_ENV: 'production' } },
    );
    Object.assign(said, JSON.parse(stdout));
  }, 60_000);

  it('throws with APP_ENV=production and with every other but test, and changes nothing', () => {
    const shut = 'setAdsBindingForTests: only with APP_ENV=test';
    expect(said).toEqual({
      said: { production: shut, preview: shut, local: shut, '': shut, undefined: shut },
      held: null,
    });
  });
});

/** The seams of advertising, each with the file that has it. */
const SEAMS: Readonly<Record<string, string>> = {
  setAdsBindingForTests: `${ADVERTISING}binding.ts`,
};
const callers = (sources: readonly Source[]): string[] =>
  Object.entries(SEAMS).flatMap(([seam, home]) =>
    filesNaming(sources, [seam], (file) => file === home),
  );
/** The simulated platform of the kernel is for tests only, too. */
const simulating = (sources: readonly Source[]): string[] =>
  sources.filter(({ code }) => /['"`]@erp\/ads\/simulate/.test(code)).map(({ file }) => file);

describe('no source file of the server', () => {
  const planted = (code: string): Source => ({ file: `${ADVERTISING}core/planted.ts`, code });

  it('calls a seam or imports the simulated platform', () => {
    const sources = serverSources();
    for (const home of Object.values(SEAMS)) {
      expect(sources.map(({ file }) => file)).toContain(home);
    }
    expect(callers(sources)).toEqual([]);
    expect(simulating(sources)).toEqual([]);
  });

  it('would do so unseen', () => {
    const one = planted(`import { setAdsBindingForTests as set } from '../binding.ts';`);
    expect(callers([one])).toEqual([one.file]);
    const other = planted(`const sim = await import('@erp/ads/simulate');`);
    expect(simulating([other])).toEqual([other.file]);
  });
});
