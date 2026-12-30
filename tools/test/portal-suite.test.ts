// The browser suite of the portal (`pnpm test:portal`, playwright.portal.config.ts): it is every spec
// file of e2e/portal, each once, and its stack is the only one of the browser suites that starts the
// portal app. The list is the runner's own, made by the command GitHub runs with `--list`: that
// starts no browser and no server and touches no database.
import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';
import { PORTS, parseStackArgs } from '../dev/lib.mjs';

const root = join(import.meta.dirname, '..', '..');
const read = (file: string) => readFileSync(join(root, file), 'utf8');

interface Suite {
  file: string;
  specs?: { id: string; title: string; tests: { projectName: string }[] }[];
  suites?: Suite[];
}
interface Listing {
  config: {
    rootDir: string;
    workers: number;
    fullyParallel: boolean;
    projects: { name: string; retries: number; repeatEach: number }[];
  };
  suites: Suite[];
  errors: unknown[];
}

let listing: Listing;
/** Each test of the listing as `<project> <file from the root>`. */
let tests: string[] = [];
beforeAll(async () => {
  // A cache of its own: tools/test/e2e-shards.test.ts says why.
  const dir = mkdtempSync(join(tmpdir(), 'portal-list-'));
  try {
    await promisify(execFile)('pnpm', ['test:portal', '--list', '--reporter=json'], {
      cwd: root,
      env: {
        ...process.env,
        // Without it the configuration rebuilds the database of the suite as it loads.
        E2E_RESET_DONE: '1',
        PLAYWRIGHT_TRANSFORM_CACHE_DIR: join(dir, 'cache'),
        PLAYWRIGHT_JSON_OUTPUT_NAME: join(dir, 'list.json'),
      },
    });
    listing = JSON.parse(readFileSync(join(dir, 'list.json'), 'utf8'));
  } finally {
    rmSync(dir, { recursive: true });
  }
  const from = listing.config.rootDir.slice(root.length + 1);
  const walk = (suite: Suite): string[] => [
    ...(suite.specs ?? []).flatMap((spec) =>
      spec.tests.map((test) => `${test.projectName} ${from}/${suite.file}`),
    ),
    ...(suite.suites ?? []).flatMap(walk),
  ];
  tests = listing.suites.flatMap(walk);
}, 120_000);

describe('the suite of the portal', () => {
  it('is every spec file of its folder, each in one project', () => {
    // Read from the folder, not from the runner: a configuration that leaves a file out is seen.
    const files = readdirSync(join(root, 'e2e/portal'), { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(?:spec|test)\.[cm]?[jt]sx?$/.test(file))
      .map((file) => `${file.startsWith('company/') ? 'company' : 'customers'} e2e/portal/${file}`)
      .sort();
    expect(listing.errors).toEqual([]);
    expect([...new Set(tests)].sort()).toEqual(files);
    for (const project of ['customers', 'company']) {
      expect(
        files.some((file) => file.startsWith(`${project} `)),
        project,
      ).toBe(true);
    }
  });

  it('runs two files at a time, those that change a company one after another, none again', () => {
    const { workers, fullyParallel, projects } = listing.config;
    expect({ workers, fullyParallel }).toEqual({ workers: 2, fullyParallel: false });
    expect(projects.map(({ name, retries, repeatEach }) => [name, retries, repeatEach])).toEqual([
      ['company', 0, 1],
      ['customers', 0, 1],
    ]);
    // The runner's listing does not name the workers of a project.
    expect(read('playwright.portal.config.ts')).toMatch(/\{ name: 'company',[^}]*\bworkers: 1,/);
  });
});

describe('the portal app in the local stack', () => {
  it('starts for the target dev always, for e2e only when it is asked for', () => {
    const portal = (...args: string[]) => (parseStackArgs(args) as { portal?: boolean }).portal;
    expect(portal()).toBe(true);
    expect(portal('--no-seed')).toBe(true);
    expect(portal('--target', 'dev', '--portal')).toBe(true);
    expect(portal('--target', 'e2e', '--no-seed')).toBe(false);
    expect(portal('--target', 'e2e', '--no-seed', '--client', 'preview')).toBe(false);
    expect(portal('--target', 'e2e', '--no-seed', '--portal')).toBe(true);
    expect(() => portal('--regions', '--portal')).toThrow(/usage:/);
  });

  it('has the port that the addresses of the browser suites name', () => {
    expect(PORTS.portalApp).toBe(3002);
    expect(read('.env.e2e')).toContain(`PORTAL_DOMAIN=portal.localhost:${PORTS.portalApp}\n`);
  });

  it('is asked for by the suite of the portal and by no other', () => {
    const configs = readdirSync(root).filter((name) => /^playwright.*\.config\.ts$/.test(name));
    const asking = configs.filter((name) => /stack\.mjs [^'"`]*--portal\b/.test(read(name)));
    expect(asking).toEqual(['playwright.portal.config.ts']);
  });
});
