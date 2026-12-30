// The gate before managed spending (Q41.1273; contract section 6, point 37): shut until a comparison of
// the invoices is registered, by nothing else, and in this version registered by no production code.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  managedSpendingRefusal,
  registerInvoiceComparison,
  resetInvoiceComparisonForTests,
} from '../../../src/advertising/managed/spending-gate.ts';
import * as server from '../../../src/index.ts';

const SHUT = 'no_invoice_comparison';
const register = (name: string) => () => registerInvoiceComparison(name as 'stand-in');

beforeEach(() => resetInvoiceComparisonForTests());
afterEach(() => {
  vi.unstubAllEnvs();
  resetInvoiceComparisonForTests();
});

describe('the gate', () => {
  it('is shut before any registration, and shut again after a reset', () => {
    expect(managedSpendingRefusal()).toBe(SHUT);
    registerInvoiceComparison('stand-in');
    expect(managedSpendingRefusal()).toBeNull();
    resetInvoiceComparisonForTests();
    expect(managedSpendingRefusal()).toBe(SHUT);
  });

  it.each(['platform-invoices', 'stand-in'] as const)(
    'takes one registration in a process: a second one after %s throws and changes nothing',
    (first) => {
      registerInvoiceComparison(first);
      for (const name of ['platform-invoices', 'stand-in']) {
        expect(register(name)).toThrow('registered in this process already');
      }
      expect(managedSpendingRefusal()).toBeNull();
    },
  );

  it.each(['production', 'staging', 'development', 'testing', '', undefined])(
    'with APP_ENV %s only the real comparison opens it, and there is no reset',
    (env) => {
      vi.stubEnv('APP_ENV', env);
      for (const name of ['stand-in', 'Platform-Invoices', 'platform-invoices ', '', 'x']) {
        expect(register(name), name).toThrow(TypeError);
      }
      expect(managedSpendingRefusal()).toBe(SHUT);
      registerInvoiceComparison('platform-invoices');
      expect(managedSpendingRefusal()).toBeNull();
      expect(() => resetInvoiceComparisonForTests()).toThrow('only with APP_ENV=test');
      expect(managedSpendingRefusal()).toBeNull();
    },
  );

  it('takes no other name in a test either', () => {
    for (const name of ['', 'x', 'toString', 'platform_invoices', null, undefined]) {
      expect(register(name as string), String(name)).toThrow(TypeError);
    }
    expect(managedSpendingRefusal()).toBe(SHUT);
  });

  it('a stand-in does not outlive APP_ENV=test', () => {
    registerInvoiceComparison('stand-in');
    vi.stubEnv('APP_ENV', 'production');
    expect(managedSpendingRefusal()).toBe(SHUT);
  });

  it('no variable of the environment opens it', () => {
    for (const value of ['platform-invoices', 'stand-in', 'true', '1']) {
      for (const name of ['INVOICE_COMPARISON', 'ADS_INVOICE_COMPARISON', 'MANAGED_SPENDING']) {
        vi.stubEnv(name, value);
      }
      expect(managedSpendingRefusal()).toBe(SHUT);
    }
  });

  it('a second copy of the module is shut although the first is open', async () => {
    registerInvoiceComparison('platform-invoices');
    vi.resetModules();
    const copy = await import('../../../src/advertising/managed/spending-gate.ts');
    expect(copy.registerInvoiceComparison).not.toBe(registerInvoiceComparison);
    expect(copy.managedSpendingRefusal()).toBe(SHUT);
    expect(managedSpendingRefusal()).toBeNull();
  });

  it('the package gives the question and the registration, and never the reset', () => {
    expect(server.managedSpendingRefusal).toBe(managedSpendingRefusal);
    expect(server.registerInvoiceComparison).toBe(registerInvoiceComparison);
    expect(Object.keys(server)).not.toContain('resetInvoiceComparisonForTests');
  });
});

// ---------- the source ----------

const ROOT = new URL('../../../../../', import.meta.url).pathname;
const GATE = 'packages/server/src/advertising/managed/spending-gate.ts';
/** Hands the names of `managed/` on; `packages/server/src/index.ts` names none itself. */
const INDEX = 'packages/server/src/advertising/managed/index.ts';
/** Beside `src` at the top of a package or an app: its tests and what a build left there. */
const BESIDE_SOURCE = new Set(['test', 'tests', 'e2e', 'dist', 'coverage']);

interface Source {
  file: string;
  text: string;
}
/**
 * Every source file of `packages/` and `apps/` outside tests. A folder named `test` further down is
 * production code like any other (`packages/server/src/inbox/channels/test/`): only the one at the
 * top of a package is passed over.
 */
function productionSources(root = ROOT): Source[] {
  /** `inPackage`: `dir` is the top of a package or an app. */
  const walk = (dir: string, inPackage: boolean): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        const passedOver =
          entry.name === 'node_modules' ||
          entry.name.startsWith('.') ||
          (inPackage && BESIDE_SOURCE.has(entry.name));
        return passedOver
          ? []
          : walk(path, dir === join(root, 'packages') || dir === join(root, 'apps'));
      }
      return /\.[cm]?[jt]sx?$/.test(entry.name) && !/\.test\.[cm]?[jt]sx?$/.test(entry.name)
        ? [path]
        : [];
    });
  return ['packages', 'apps'].flatMap((dir) =>
    walk(join(root, dir), false).map((path) => ({
      file: relative(root, path),
      text: readFileSync(path, 'utf8'),
    })),
  );
}

/**
 * Where the registration or the reset is named at all, so that no other name for it hides a call: the
 * gate declares both, and the index hands the registration on.
 */
function namesOf(sources: readonly Source[]): string[] {
  return sources.flatMap(({ file, text }) =>
    [...text.matchAll(/registerInvoiceComparison\w*|resetInvoiceComparison\w*/g)].flatMap((m) => {
      const line = text.slice(text.lastIndexOf('\n', m.index) + 1).split('\n')[0] ?? '';
      const declared = file === GATE && line.startsWith(`export function ${m[0]}(`);
      const inMessage = file === GATE && line.includes(`Error('${m[0]}: `);
      const handedOn = file === INDEX && line === '  registerInvoiceComparison,';
      return declared || inMessage || handedOn ? [] : [`${file}: ${line.trim()}`];
    }),
  );
}

describe('the source', () => {
  it('production code registers no comparison', () => {
    const sources = productionSources();
    const files = sources.map((source) => source.file);
    // Both sides of the gate and every app are among what was read.
    for (const file of [
      GATE,
      INDEX,
      'packages/server/src/index.ts',
      'packages/server-admin/src/procedures/advertising/managed.ts',
      'packages/server/src/inbox/channels/test/adapter.ts',
    ]) {
      expect(files).toContain(file);
    }
    for (const app of readdirSync(join(ROOT, 'apps'), { withFileTypes: true })) {
      if (!app.isDirectory()) continue;
      expect(
        files.some((file) => file.startsWith(`apps/${app.name}/`)),
        app.name,
      ).toBe(true);
    }
    expect(files.length).toBeGreaterThan(1000);
    expect(namesOf(sources)).toEqual([]);
  }, 30_000);

  it('reads production code in a folder named like a folder of tests, and no test', () => {
    const root = mkdtempSync(join(tmpdir(), 'spending-gate-'));
    const call = "registerInvoiceComparison('platform-invoices');\n";
    const read = [
      'apps/b/index.cjs',
      'apps/b/server/tests/start.tsx',
      'packages/a/src/channels/test/adapter.ts',
      'packages/a/src/dist/e2e/run.mjs',
    ];
    const passedOver = [
      'apps/b/e2e/a.ts',
      'apps/b/dist/a.js',
      'packages/a/test/a.ts',
      'packages/a/tests/helpers/a.ts',
      'packages/a/coverage/a.js',
      'packages/a/src/a.test.ts',
      'packages/a/src/.cache/a.ts',
      'packages/a/src/node_modules/x/index.js',
      'packages/a/src/a.md',
    ];
    try {
      for (const file of [...read, ...passedOver]) {
        mkdirSync(dirname(join(root, file)), { recursive: true });
        writeFileSync(join(root, file), call);
      }
      const sources = productionSources(root);
      expect(sources.map((source) => source.file).sort()).toEqual(read);
      expect(namesOf(sources)).toHaveLength(read.length);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('would find a call, another name for it and the reset', () => {
    const planted = [
      "registerInvoiceComparison('platform-invoices');",
      "import { registerInvoiceComparison as open } from '@erp/server';",
      "server['registerInvoiceComparison']('stand-in');",
      'resetInvoiceComparisonForTests();',
      "const register = registerInvoiceComparison; register('stand-in');",
    ];
    for (const text of planted) {
      for (const file of [
        'apps/client/server/index.ts',
        'packages/server/src/index.ts',
        INDEX,
        GATE,
      ]) {
        expect(namesOf([{ file, text }]), `${file}: ${text}`).toHaveLength(1);
      }
    }
  });
});
