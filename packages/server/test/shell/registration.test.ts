// Every module registers its own entries in its handler file (autobuild/steps/TUI01A-DESIGN.md
// section 2): the entries are there once the API is loaded, in the hosted function too, their texts
// are in the catalog, and two branches that each add one merge without a conflict.
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import '../../src/index.ts';
// @ts-expect-error plain Node script without declarations
import { buildFunctions } from '../../../../tools/build/functions.mjs';
import { shellEntries } from '../../src/shell/registry.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const root = join(import.meta.dirname, '..', '..', '..', '..');
const handlers = join(root, 'packages/server/src/procedures');
const read = (path: string) => readFileSync(path, 'utf8');

/** The calls of `registerShellEntries` in a file, at the start of a line and to its end. */
const CALLS = /^registerShellEntries\([\s\S]*?^\}?\);$/gm;
const keysIn = (text: string): string[] =>
  (text.match(CALLS) ?? []).flatMap((call) =>
    [...call.matchAll(/\bkey: '([^']+)'/g)].map((m) => m[1] as string),
  );
/** The keys each handler file registers, those in a folder of their own (`intake/`) included. */
const byFile = new Map(
  readdirSync(handlers, { encoding: 'utf8', recursive: true })
    .filter((file) => file.endsWith('.ts'))
    .filter((file) => read(join(handlers, file)).includes('registerShellEntries('))
    .map((file) => [file, keysIn(read(join(handlers, file)))]),
);

const catalog = JSON.parse(read(join(root, 'packages/i18n/locales/en.json'))) as object;
/** Whether the English catalog has a text at `ns:a.b`, or its plural forms. */
function hasText(key: string): boolean {
  const [ns = '', path = ''] = key.split(':');
  const steps = [ns, ...path.split('.')];
  const last = steps.pop() as string;
  let node: unknown = catalog;
  for (const step of steps) node = (node as Record<string, unknown> | undefined)?.[step];
  const texts = node as Record<string, unknown> | undefined;
  const has = (name: string) => typeof texts?.[name] === 'string';
  return has(last) || (has(`${last}_one`) && has(`${last}_other`));
}

describe('the registered entries', () => {
  it('are those of every handler file that registers some', () => {
    expect([...byFile.keys()]).toEqual(
      expect.arrayContaining(['builder.ts', 'connections.ts', 'members.ts', 'org.ts']),
    );
    const registered = shellEntries().map((e) => e.key);
    for (const [file, keys] of byFile) {
      expect(keys.length, file).toBeGreaterThan(0);
      expect(registered, file).toEqual(expect.arrayContaining(keys));
    }
    const own = keysIn(read(join(root, 'packages/server/src/shell/answer.ts')));
    expect(registered.sort()).toEqual([...own, ...[...byFile.values()].flat()].sort());
  });

  it('have texts of the catalog, addresses from the root and an icon in Settings', () => {
    expect(hasText('shell:no.such.text')).toBe(false);
    for (const e of shellEntries()) {
      expect(hasText(e.labelKey), `${e.key}: ${e.labelKey}`).toBe(true);
      if (e.number) expect(hasText(e.number.textKey), `${e.key}: number`).toBe(true);
      if (e.soldApart) expect(hasText(e.soldApart.aboutKey), `${e.key}: soldApart`).toBe(true);
      if ('route' in e.opens) expect(e.opens.route, e.key).toMatch(/^\/[a-z]/);
      else expect(e.place, e.key).toBe('menu');
      if (e.group) expect(e.place, e.key).toBe('menu');
      if (e.place === 'settings') expect(e.icon, e.key).toBeDefined();
    }
  });

  it('are in the function the client deployment runs', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'erp-shell-bundle-'));
    try {
      const out = await buildFunctions({ app: 'client', functionsOnly: true, outDir });
      const bundle = read(out.files.function);
      for (const key of ['connections', 'device', 'organisation']) {
        expect(bundle, key).toMatch(
          new RegExp(`^registerShellEntries\\((?:(?!^\\S)[\\s\\S])*?\\bkey: "${key}"`, 'm'),
        );
      }
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 180_000);
});

describe('two branches that each add an entry', () => {
  let repo: string;
  const git = (...args: string[]) => {
    const result = spawnSync(
      'git',
      ['-c', 'user.name=test', '-c', 'user.email=test@example.test', ...args],
      {
        cwd: repo,
        encoding: 'utf8',
        env: {
          // Never the repository a git hook runs in, and no configuration of the machine.
          ...Object.fromEntries(
            Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
          ),
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_CONFIG_SYSTEM: '/dev/null',
        },
      },
    );
    return { status: result.status, text: `${result.stdout}${result.stderr}` };
  };
  const done = (...args: string[]) => {
    const { status, text } = git(...args);
    expect(status, `git ${args.join(' ')}: ${text}`).toBe(0);
  };
  /** Adds an entry behind the first one of a file, as a builder of that module would. */
  const add = (file: string, key: string) => {
    const text = read(join(repo, file));
    const [call] = text.match(CALLS) ?? [];
    if (!call) throw new Error(`${file} registers nothing`);
    const entry = `registerShellEntries({
  key: '${key}',
  place: 'settings',
  labelKey: 'shell:${key}.menu',
  icon: 'star',
  opens: { route: '/settings/${key}' },
  feature: 'core',
  order: 200,
});`;
    writeFileSync(
      join(repo, file),
      text.replace(call, () => `${call}\n${entry}`),
    );
  };

  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), 'erp-shell-merge-'));
    copyFileSync(join(root, 'biome.json'), join(repo, 'biome.json'));
    for (const file of ['connections.ts', 'device.ts']) {
      copyFileSync(join(handlers, file), join(repo, file));
    }
  });
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  it('merge without a conflict, and the result passes biome', () => {
    done('init', '-q', '-b', 'main');
    done('add', '.');
    done('commit', '-q', '-m', 'start');
    for (const [branch, file, key] of [
      ['one', 'connections.ts', 'first'],
      ['two', 'device.ts', 'second'],
    ] as const) {
      done('switch', '-q', '-c', branch, 'main');
      add(file, key);
      done('commit', '-q', '-am', branch);
    }
    done('switch', '-q', 'main');
    done('merge', '-q', '--no-edit', 'one');
    done('merge', '-q', '--no-edit', 'two');
    expect(keysIn(read(join(repo, 'connections.ts')))).toEqual(['connections', 'first']);
    expect(keysIn(read(join(repo, 'device.ts')))).toEqual(['device', 'second']);
    const biome = spawnSync(join(root, 'node_modules/.bin/biome'), ['check', '.'], {
      cwd: repo,
      encoding: 'utf8',
    });
    expect(biome.status, `${biome.stdout}${biome.stderr}`).toBe(0);
    expect(`${biome.stdout}${biome.stderr}`).toMatch(/Checked [2-9] files/);
  }, 60_000);
});
