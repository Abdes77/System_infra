// The licence check's package list (TVSPS03): one `pnpm ls` listing plus a walk of the
// dependency fields gives every installed package with its licence and the production or
// development split; shown on a small pnpm-like folder with a fake pnpm. Also: the real check
// on this repository, and a folder with dependencies but nothing installed.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { declaredLicence, installedPackages, verdict } from '../licences.mjs';

const script = join(import.meta.dirname, '..', 'licences.mjs');
const repo = join(import.meta.dirname, '..', '..', '..');
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'licences-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const json = (rel: string, value: unknown) => {
  mkdirSync(join(root, rel), { recursive: true });
  writeFileSync(join(root, rel, 'package.json'), JSON.stringify(value));
};
const store = (id: string, name: string) => `node_modules/.pnpm/${id}/node_modules/${name}`;
/** A link at `from` (relative to root) to the folder `to` (relative to root). */
const link = (from: string, to: string) => {
  mkdirSync(dirname(join(root, from)), { recursive: true });
  symlinkSync(relative(dirname(join(root, from)), join(root, to)), join(root, from));
};

/** root (dev: tool) and project app (lib, dev: peerdev); lib has sub, peers and an unused one. */
function layout() {
  json('.', { name: 'root', private: true, devDependencies: { tool: '1' } });
  json('app', {
    name: 'app',
    private: true,
    dependencies: { lib: '1' },
    devDependencies: { peerdev: '1' },
  });
  json(store('tool@1.0.0', 'tool'), { name: 'tool', version: '1.0.0', license: 'MPL-2.0' });
  json(store('lib@1.0.0', 'lib'), {
    name: 'lib',
    version: '1.0.0',
    license: 'MIT',
    dependencies: { sub: '2' },
    peerDependencies: { peerdev: '*', unused: '*', req: '*' },
    peerDependenciesMeta: { peerdev: { optional: true }, unused: { optional: true } },
  });
  json(store('sub@2.0.0', 'sub'), { name: 'sub', version: '2.0.0', licenses: [{ type: 'ISC' }] });
  json(store('peerdev@1.0.0', 'peerdev'), {
    name: 'peerdev',
    version: '1.0.0',
    license: 'BSD-3-Clause',
  });
  json(store('unused@1.0.0', 'unused'), { name: 'unused', version: '1.0.0', license: 'CC0-1.0' });
  json(store('req@1.0.0', 'req'), { name: 'req', version: '1.0.0' });
  link('node_modules/tool', store('tool@1.0.0', 'tool'));
  link('app/node_modules/lib', store('lib@1.0.0', 'lib'));
  link('app/node_modules/peerdev', store('peerdev@1.0.0', 'peerdev'));
  for (const [name, id] of [
    ['sub', 'sub@2.0.0'],
    ['peerdev', 'peerdev@1.0.0'],
    ['unused', 'unused@1.0.0'],
    ['req', 'req@1.0.0'],
  ]) {
    link(`node_modules/.pnpm/lib@1.0.0/node_modules/${name}`, store(id, name));
  }
  const listed = [
    '.',
    'app',
    store('tool@1.0.0', 'tool'),
    store('lib@1.0.0', 'lib'),
    store('sub@2.0.0', 'sub'),
    store('peerdev@1.0.0', 'peerdev'),
    store('unused@1.0.0', 'unused'),
    store('req@1.0.0', 'req'),
    // An optional package of another platform: listed by pnpm, never installed.
    store('other-os@1.0.0', 'other-os'),
  ];
  const calls: string[][] = [];
  const list = async (args: string[]) => {
    calls.push(args);
    if (args[0] === 'ls') return `${listed.map((p) => join(root, p)).join('\n')}\n`;
    return JSON.stringify({ 'Apache-2.0': [{ name: 'req', versions: ['1.0.0'] }] });
  };
  return { list, calls };
}

describe('installedPackages', () => {
  it('lists every installed package once with its licence and its split', async () => {
    const { list, calls } = layout();
    const { packages, problems } = await installedPackages(root, list);
    expect(problems).toEqual([]);
    const byName = Object.fromEntries(packages.map((p) => [p.name, [p.licenses, p.dev]]));
    expect(byName).toEqual({
      'tool@1.0.0': ['MPL-2.0', true],
      'lib@1.0.0': ['MIT', false],
      'sub@2.0.0': ['ISC', false],
      // An optional peer the project installs itself counts as production.
      'peerdev@1.0.0': ['BSD-3-Clause', false],
      // An optional peer the project does not install stays development.
      'unused@1.0.0': ['CC0-1.0', true],
      // A required peer is production; its licence comes from pnpm's licence file reading.
      'req@1.0.0': ['Apache-2.0', false],
    });
    expect(calls[0]).toEqual(['ls', '-r', '--depth', 'Infinity', '--parseable']);
    expect(calls[1]).toEqual(['licenses', 'list', '--json']);
    expect(packages.map((p) => verdict(p)).filter(Boolean)).toEqual([]);
  });

  it('asks pnpm for licence files only when a package has no licence field', async () => {
    const { list, calls } = layout();
    json(store('req@1.0.0', 'req'), { name: 'req', version: '1.0.0', license: 'MIT' });
    await installedPackages(root, list);
    expect(calls).toHaveLength(1);
  });

  it('a production package under a development-only licence fails', async () => {
    const { list } = layout();
    json('app', { name: 'app', private: true, dependencies: { lib: '1', tool: '1' } });
    link('app/node_modules/tool', store('tool@1.0.0', 'tool'));
    const { packages } = await installedPackages(root, list);
    expect(packages.find((p) => p.name === 'tool@1.0.0')).toMatchObject({ dev: false });
    expect(packages.map((p) => verdict(p)).filter(Boolean)).toEqual([
      'tool@1.0.0: licence MPL-2.0 is not allowed (production dependency)',
    ]);
  });

  it('names an unreadable package.json', async () => {
    const { list } = layout();
    writeFileSync(join(root, store('sub@2.0.0', 'sub'), 'package.json'), '{ not json');
    const { problems } = await installedPackages(root, list);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/sub@2\.0\.0.*package\.json: unreadable/);
  });

  it('reads the licence fields of package.json', () => {
    expect(declaredLicence({ license: 'MIT' })).toBe('MIT');
    expect(declaredLicence({ license: { type: 'ISC' } })).toBe('ISC');
    expect(declaredLicence({ licenses: [{ type: 'MIT' }, 'Apache-2.0'] })).toBe(
      'MIT OR Apache-2.0',
    );
    expect(declaredLicence({})).toBe('');
  });
});

describe('the licence check', () => {
  it('passes on this repository, in seconds', () => {
    const t0 = Date.now();
    const r = spawnSync('node', [script], { cwd: repo, encoding: 'utf8' });
    expect(r.stderr).toBe('');
    expect(r.stdout).toMatch(/^licences ok: \d{3,} packages\n$/);
    expect(Date.now() - t0).toBeLessThan(30_000);
  }, 60_000);

  it('runs as a command also when started through a link to the script', () => {
    // Node runs a linked main script from its real path; the check must still run, never pass
    // silently without looking.
    const linked = join(root, 'licences-link.mjs');
    symlinkSync(script, linked);
    const gpl = join(import.meta.dirname, '..', 'fixtures', 'licences', 'gpl');
    const r = spawnSync('node', [linked, gpl], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('licences check failed');
  }, 60_000);

  it('fails on a folder with dependencies and nothing installed', () => {
    json('.', { name: 'x', private: true, devDependencies: { 'left-pad': '1.3.0' } });
    writeFileSync(
      join(root, 'THIRD_PARTY.md'),
      '| File | Source | Commit | Licence | Changes |\n| --- | --- | --- | --- | --- |\n',
    );
    const r = spawnSync('node', [script, root], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('licences check failed');
    expect(r.stderr).toContain('found no installed package');
  }, 60_000);
});
