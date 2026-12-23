// @vitest-environment node
// What is written down agrees with the code: every refusal is used and tested, and everything the
// pages leave open has its line for the live check.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { WIRE_NOTES } from '../../src/index.ts';
import { REFUSALS } from '../../src/refuse.ts';
import { CASES } from './common.ts';

const here = dirname(fileURLToPath(import.meta.url));
const filesIn = (folder: string, except: string[] = []) =>
  readdirSync(folder)
    .filter((name) => name.endsWith('.ts') && !except.includes(name))
    .map((name) => readFileSync(join(folder, name), 'utf8'));
const source = filesIn(join(here, '..', '..', 'src')).join('\n');
const tests = [
  ...filesIn(join(here, '..'), ['refuse.test.ts']),
  ...filesIn(here, ['notes.test.ts']),
].join('\n');

const HEADING = '## Advertising: the TikTok wire (track TADT)';
const todo = readFileSync(join(here, '../../../../docs/HUMAN_TODO.md'), 'utf8');
const [, after = ''] = todo.split(`\n${HEADING}\n`);
const section = after.split('\n## ')[0] as string;
const lines = [...section.matchAll(/^- TADT-5, ([\w.]+(?: [\w.]+)*): (.+)$/gm)];

describe('the refusals', () => {
  it.each(REFUSALS)('%s is used by the source and tested', (code) => {
    const used = new RegExp(`refuse\\(\\s*'${code}'`);
    expect(source).toMatch(used);
    expect(tests).toMatch(new RegExp(`\\b${code}\\b`));
  });

  it('are the only codes the source refuses with', () => {
    const codes = [...source.matchAll(/\brefuse\(\s*'(\w+)'/g)].map((match) => match[1]);
    expect(codes.length).toBeGreaterThan(REFUSALS.length);
    for (const code of codes) expect(REFUSALS).toContain(code);
  });
});

describe('the lines of TADT-5', () => {
  const open = Object.entries(WIRE_NOTES).filter(([, { confirmed }]) => !confirmed);
  const named = new Set(lines.map((match) => match[1] as string));

  it('stand for every note that is not confirmed', () => {
    expect(open.length).toBeGreaterThan(10);
    for (const [name] of open) expect([...named], name).toContain(name);
  });

  it('stand for nothing else, and say something', () => {
    named.delete('every operation');
    expect([...named].sort()).toEqual(open.map(([name]) => name).sort());
    for (const [, name, text = ''] of lines) expect(text.length, name).toBeGreaterThan(40);
    // A line of another form would be missed by both checks above.
    expect(section.match(/^- TADT-5/gm)).toHaveLength(lines.length);
  });

  it('are named by a note that says what is not confirmed', () => {
    for (const [name, { note }] of open) expect(note, name).toMatch(/not confirmed/i);
  });
});

describe('the fixtures', () => {
  it.each(CASES)('%s: one that is not confirmed gives its reason', (name, one) => {
    for (const { file, source: from } of [...one.builds, ...one.answers, ...one.errors]) {
      if (from.confirmed) continue;
      expect(from.note.trim().length, file).toBeGreaterThan(10);
      expect(WIRE_NOTES[name]?.confirmed, file).toBe(false);
    }
  });
});
