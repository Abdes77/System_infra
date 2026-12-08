// The corpus of the workflow format (step T08BS07): `test/corpus/*.json` hold one example each,
// `{ about, body, issues }`, and `docs/WORKFLOWS.md` shows them. The corpus only grows: a new rule
// or a new step type adds files; a file is never edited to make the code pass.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  simulate,
  stepTypes,
  treeIssues,
  type WorkflowBody,
  type WorkflowIssue,
  workflowIssues,
} from '../src/index.ts';

const corpusDir = join(import.meta.dirname, 'corpus');
const docPath = join(import.meta.dirname, '..', '..', '..', 'docs', 'WORKFLOWS.md');

type Example = { about: string; body: WorkflowBody; issues: WorkflowIssue[] };
const files = readdirSync(corpusDir).sort();
const examples = new Map<string, Example>(
  files.map((name) => [name, JSON.parse(readFileSync(join(corpusDir, name), 'utf8')) as Example]),
);
const valid = [...examples].filter(([, e]) => e.issues.length === 0);
const refused = [...examples].filter(([, e]) => e.issues.length > 0);

const TRIGGER_KINDS = ['record', 'schedule', 'button', 'webhook'] as const;
const CODES = [
  'invalid_shape',
  'duplicate_step',
  'unknown_step',
  'step_reached_twice',
  'unreachable_step',
  'start_missing',
  'too_many_steps',
  'invalid_name',
  'name_taken',
  'deleted_alone',
  'invalid_schedule',
  'invalid_template',
  'author_text_formula',
  'too_large',
  'unknown_name',
];

/** An issue as the corpus writes it: `path` and `code`, with `from` and `to` where given. */
const reduced = (i: WorkflowIssue, withRange: boolean) => ({
  path: i.path,
  code: i.code,
  ...(withRange && i.from !== undefined ? { from: i.from } : {}),
  ...(withRange && i.to !== undefined ? { to: i.to } : {}),
});
const key = (i: { path: string; code: string; from?: number; to?: number }) =>
  JSON.stringify([i.path, i.code, i.from ?? null, i.to ?? null]);

describe('the corpus files', () => {
  it('are named <area>-<what>.json in lower case', () => {
    expect(files.length).toBeGreaterThanOrEqual(24);
    for (const name of files) expect(name).toMatch(/^[a-z0-9.-]+\.json$/);
  });

  it.each(files)('%s has exactly about, body and issues', (name) => {
    const example = examples.get(name) as Example;
    expect(Object.keys(example).sort()).toEqual(['about', 'body', 'issues']);
    expect(typeof example.about).toBe('string');
    expect(example.about).not.toBe('');
    expect(example.about).not.toContain('\n');
    expect(Array.isArray(example.issues)).toBe(true);
  });

  it.each(files)('%s: treeIssues gives the issues the file lists', (name) => {
    const { body, issues } = examples.get(name) as Example;
    const got = treeIssues(body);
    // `from` and `to` are compared where the file gives them.
    const listed = new Map(issues.map((i) => [`${i.path}\u0000${i.code}`, i]));
    const actual = got.map((i) => {
      const want = listed.get(`${i.path}\u0000${i.code}`);
      return reduced(i, want?.from !== undefined || want?.to !== undefined);
    });
    expect(new Set(actual.map(key))).toEqual(new Set(issues.map(key)));
    expect(actual).toHaveLength(issues.length);
  });
});

describe('the coverage rules', () => {
  const stepOf = (body: WorkflowBody, type: string) => body.steps.filter((s) => s.type === type);

  it.each(TRIGGER_KINDS)('has a valid and a refused file for the %s trigger', (kind) => {
    expect(valid.some(([, e]) => e.body.trigger.kind === kind)).toBe(true);
    expect(
      refused.some(
        ([, e]) =>
          e.body.trigger.kind === kind &&
          e.issues.some((i) => i.path === 'trigger' || i.path.startsWith('trigger.')),
      ),
    ).toBe(true);
  });

  it('knows the eight step types', () => {
    expect(stepTypes().map((d) => d.type)).toHaveLength(8);
  });

  it.each(stepTypes().map((d) => d.type))('has a valid and a refused file for %s', (type) => {
    expect(valid.some(([, e]) => stepOf(e.body, type).length > 0)).toBe(true);
    expect(
      refused.some(([, e]) =>
        stepOf(e.body, type).some((s) =>
          e.issues.some((i) => i.path === `steps.${s.id}` || i.path.startsWith(`steps.${s.id}.`)),
        ),
      ),
    ).toBe(true);
  });

  it('shows every code in a refused file', () => {
    const shown = new Set(refused.flatMap(([, e]) => e.issues.map((i) => i.code)));
    expect([...shown].sort()).toEqual([...CODES].sort());
  });

  it('shows too_many_steps with 101 steps and both invalid_template cases', () => {
    const many = examples.get('tree-too-many-steps.json') as Example;
    expect(many.body.steps).toHaveLength(101);
    const templateTexts = refused.filter(([, e]) =>
      e.issues.some((i) => i.code === 'invalid_template'),
    );
    expect(templateTexts.length).toBeGreaterThanOrEqual(2);
  });
});

describe('the valid files', () => {
  it.each(valid.map(([name]) => name))('%s passes every check and its walk ends done', (name) => {
    const { body } = examples.get(name) as Example;
    expect(workflowIssues(body, () => [])).toEqual([]);
    const walk = simulate(body, {});
    expect(walk.end).toBe('done');
    expect(new Set(walk.path).size).toBe(walk.path.length);
  });
});

describe('docs/WORKFLOWS.md', () => {
  const lines = readFileSync(docPath, 'utf8').split('\n');
  const markers = lines.flatMap((line, at) => {
    const m = /^<!-- corpus: (.+) -->$/.exec(line);
    return m ? [{ file: m[1] as string, at }] : [];
  });

  it('has an example for every trigger kind and step type', () => {
    expect(markers.length).toBeGreaterThanOrEqual(12);
    const named = markers.map((m) => examples.get(m.file));
    for (const kind of TRIGGER_KINDS) {
      expect(named.some((e) => e?.issues.length === 0 && e.body.trigger.kind === kind)).toBe(true);
    }
    for (const { type } of stepTypes()) {
      expect(
        named.some((e) => e?.issues.length === 0 && e.body.steps.some((s) => s.type === type)),
      ).toBe(true);
    }
  });

  it.each(markers.map((m) => [m.file, m.at] as const))(
    '%s: the json block after the marker is the file body',
    (file, at) => {
      const example = examples.get(file);
      expect(example, `${file} is not in the corpus`).toBeDefined();
      let i = at + 1;
      while (lines[i] === '') i += 1;
      expect(lines[i], `${file}: a json block follows the marker`).toBe('```json');
      const end = lines.indexOf('```', i + 1);
      expect(end).toBeGreaterThan(i);
      expect(JSON.parse(lines.slice(i + 1, end).join('\n'))).toEqual(example?.body);
    },
  );

  it('names a corpus file once at most', () => {
    const names = markers.map((m) => m.file);
    expect(new Set(names).size).toBe(names.length);
  });
});
