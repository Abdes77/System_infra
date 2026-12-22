// The set of attack cases itself: complete, well formed and readable. The cases are run by the steps
// they name. No id is written here as a literal: the plan's check would take it for a case that is run.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { leadAttack, pageTimeAttack, readAttacks } from './cases.ts';

const GROUPS = [
  'moves',
  'page-proof',
  'bells',
  'answers',
  'landing',
  'foreign-ids',
  'leaks',
  'role',
];
const VERDICTS = [
  'take',
  'drop clock',
  'drop before_hold',
  'drop not_ours',
  'drop form_not_read',
  'hold newer_than_proof',
  'hold ad_unknown',
];
const COMMON = ['id', 'title', 'step', 'given', 'attempt', 'expect'];
const TABLE = [...COMMON, 'proofs', 'at', 'now', 'form', 'ad', 'verdict', 'why'];

const here = dirname(fileURLToPath(import.meta.url));
const fileOf = (name: string): { group: string; cases: Record<string, unknown>[] } =>
  JSON.parse(readFileSync(join(here, `${name}.json`), 'utf8'));
const all = [...readAttacks().values()];
const filled = (text: unknown) => typeof text === 'string' && text.trim().length > 0;
const isInstant = (text: string) =>
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{3})?Z$/.test(text) && !Number.isNaN(Date.parse(text));

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true });
});

describe('the attack cases of leads', () => {
  it('has a file for each group, and only cases of the eight groups', () => {
    for (const group of GROUPS) {
      expect(fileOf(group).group).toBe(group);
      expect(fileOf(group).cases.length).toBeGreaterThan(0);
    }
    expect([...new Set(all.map((c) => c.group))].sort()).toEqual([...GROUPS].sort());
    expect(all.length).toBeGreaterThanOrEqual(80);
  });

  it('gives each case an id of its group, and no id twice', () => {
    const ids = [...GROUPS, 'page-time'].flatMap((name) => fileOf(name).cases.map((c) => c.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of all) {
      expect(c.id.replace(/-[1-9]\d*$/, ''), c.id).toBe(c.group);
      expect(leadAttack(c.id)).toEqual(c);
    }
  });

  it('fills every member', () => {
    for (const c of all) {
      expect(filled(c.title), c.id).toBe(true);
      expect(c.step, c.id).toMatch(/^TADIS\d\d[a-d]?$/);
      for (const list of [c.given, c.attempt, c.expect]) {
        expect(Array.isArray(list) && list.length > 0 && list.every(filled), c.id).toBe(true);
      }
    }
    for (const group of GROUPS) {
      for (const c of fileOf(group).cases) {
        expect(Object.keys(c).sort(), String(c.id)).toEqual([...COMMON].sort());
      }
    }
  });

  it('throws for an unknown id', () => {
    for (const id of ['', 'moves', 'moves-0', `moves-${all.length + 1000}`, 'constructor']) {
      expect(() => leadAttack(id), id).toThrow(`no attack case "${id}"`);
    }
  });

  it('gives every row of page-time.json an input and a verdict of the closed list', () => {
    const table = fileOf('page-time');
    expect(table.group).toBe('page-proof');
    const seen = new Set<string>();
    for (const entry of table.cases) {
      expect(Object.keys(entry).sort(), String(entry.id)).toEqual([...TABLE].sort());
      const row = pageTimeAttack(leadAttack(String(entry.id)));
      expect(row.proofs.length, row.id).toBeGreaterThan(0);
      for (const { from, signedFrom, until } of row.proofs) {
        const inOrder = signedFrom === null ? [from, until] : [from, signedFrom, until];
        expect(inOrder.every(isInstant), row.id).toBe(true);
        const times = inOrder.map((text) => Date.parse(text));
        expect(times, row.id).toEqual([...times].sort((a, b) => a - b));
        // A proof is never younger than the moment of the judgment.
        expect(Date.parse(until), row.id).toBeLessThanOrEqual(Date.parse(row.now));
      }
      expect([row.at, row.now].every(isInstant), row.id).toBe(true);
      expect(Object.values(row.form).map((v) => typeof v)).toEqual(['boolean', 'boolean']);
      expect(Object.keys(row.form).sort()).toEqual(['ours', 'reading']);
      expect(['ours', 'foreign', 'unknown', 'none']).toContain(row.ad);
      expect(filled(row.why), row.id).toBe(true);
      const verdict = Object.values(row.verdict).join(' ');
      expect(VERDICTS, row.id).toContain(verdict);
      expect(row.expect, row.id).toEqual([verdict.replace(' ', ', ')]);
      seen.add(verdict);
    }
    expect([...seen].sort()).toEqual([...VERDICTS].sort());
  });

  it('takes a case of another file for no row of the table', () => {
    const first = String(fileOf('moves').cases[0]?.id);
    expect(() => pageTimeAttack(leadAttack(first))).toThrow('is no row of page-time.json');
  });

  it('reads cases that are added in a second folder, and passes over one that is not there', () => {
    const root = mkdtempSync(join(tmpdir(), 'lead-attacks-'));
    folders.push(root);
    const added = join(root, 'attacks-added');
    expect(readAttacks([here, added]).size).toBe(readAttacks([here]).size);
    mkdirSync(added);
    const entry = { ...fileOf('moves').cases[0], id: 'moves-9001' };
    const write = (cases: unknown[]) =>
      writeFileSync(join(added, 'more.json'), JSON.stringify({ group: 'moves', cases }));
    write([entry]);
    expect(readAttacks([here, added]).get('moves-9001')?.group).toBe('moves');
    write([fileOf('moves').cases[0]]);
    expect(() => readAttacks([here, added])).toThrow('stands twice');
  });
});
