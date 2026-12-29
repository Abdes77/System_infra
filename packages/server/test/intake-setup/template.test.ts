// What a template says about its record types: the shape check, and the file of the CRM template.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FieldBody } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { parseTemplateHints } from '../../src/intake-setup/index.ts';
import { CRM, EMPTY, liveOf } from './support.ts';

const file: unknown = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'intake', 'setup.json'), 'utf8'),
);
const issuesOf = (data: unknown): string[] => {
  const result = parseTemplateHints(data);
  return result.ok ? expect.fail('no issue') : result.issues;
};
const types = (value: unknown) => ({ version: 1, types: value });
const stage = { field: 'stage', won: 'won', lost: 'lost' };

describe('hints: setup.json of the CRM template', () => {
  it('names exactly the stage, the tags and the owners', () => {
    expect(parseTemplateHints(file)).toEqual({
      ok: true,
      hints: {
        types: {
          deal: { stage, owner: 'owner' },
          contact: { tags: 'tags', owner: 'owner' },
          company: { owner: 'owner' },
          lead: { owner: 'assignee' },
          task: { owner: 'assignee' },
        },
      },
    });
  });

  it('names only types, fields and options the template has, each of a fitting type', () => {
    const parsed = parseTemplateHints(file);
    if (!parsed.ok) expect.fail(parsed.issues.join('\n'));
    const live = liveOf(CRM, EMPTY);
    for (const [typeKey, hint] of Object.entries(parsed.hints.types)) {
      const type = live.find((o) => o.kind === 'record_type' && o.key === typeKey);
      const field = (key: string): FieldBody => {
        const found = live.find(
          (o) => o.kind === 'field' && o.key === key && o.body.typeId === type?.id,
        );
        return found?.kind === 'field' ? found.body : expect.fail(`no field ${typeKey}.${key}`);
      };
      if (hint.stage) {
        const body = field(hint.stage.field);
        expect(['choice', 'multiChoice']).toContain(body.type);
        const options = body.options?.map((o) => o.id);
        expect(options).toContain(hint.stage.won);
        expect(options).toContain(hint.stage.lost);
      }
      if (hint.tags) expect(field(hint.tags).type).toBe('multiChoice');
      if (hint.owner) expect(field(hint.owner).type).toBe('user');
    }
  });
});

describe('hints: broken data gives issues and no exception', () => {
  it.each([
    ['null', null],
    ['nothing', undefined],
    ['a text', '{"version":1}'],
    ['an array', []],
    ['an empty object', {}],
    ['a wrong version', { version: 2, types: {} }],
    ['a version as text', { version: '1', types: {} }],
    ['no types', { version: 1 }],
    ['types as an array', types([])],
    ['an extra member', { version: 1, types: {}, note: '' }],
    ['an extra member of a type', types({ thing: { colour: 'red' } })],
    ['an extra member of a stage', types({ thing: { stage: { ...stage, open: 'open' } } })],
    ['a stage without its lost option', types({ thing: { stage: { field: 'a', won: 'b' } } })],
    ['one option for won and lost', types({ thing: { stage: { ...stage, lost: 'won' } } })],
    ['an empty option', types({ thing: { stage: { ...stage, won: '' } } })],
    ['a type key that is no key', types({ 'My type': {} })],
    ['a field key that is no key', types({ thing: { tags: '__proto__' } })],
    ['a field as a number', types({ thing: { owner: 7 } })],
    ['__proto__ as a member', JSON.parse('{"version":1,"types":{},"__proto__":{}}')],
    ['__proto__ as a type', JSON.parse('{"version":1,"types":{"__proto__":{"owner":"a"}}}')],
    ['__proto__ in a type', JSON.parse('{"version":1,"types":{"thing":{"__proto__":{}}}}')],
  ])('%s', (_name, data) => {
    const issues = issuesOf(data);
    expect(issues.length).toBeGreaterThan(0);
    for (const issue of issues) expect(issue).toMatch(/^.+: .+/s);
  });

  it('takes 200 types and refuses 201', () => {
    const many = (n: number) =>
      types(Object.fromEntries(Array.from({ length: n }, (_, i) => [`t${i}`, { owner: 'a' }])));
    expect(parseTemplateHints(many(200)).ok).toBe(true);
    expect(issuesOf(many(201))).toEqual(['types: more than 200 types']);
  });

  it('says where the mistake is, and takes a key that is a member of every object', () => {
    expect(issuesOf(types({ thing: { owner: 'A b' } }))).toEqual(['types.thing.owner: not a key']);
    const parsed = parseTemplateHints(types({ constructor: { owner: 'owner' } }));
    expect(parsed.ok && Object.keys(parsed.hints.types)).toEqual(['constructor']);
  });
});

describe('review 7: the hints are handed in', () => {
  it('no source of the folder opens a file, loads code or names the folder of the templates', () => {
    const folder = join(import.meta.dirname, '..', '..', 'src', 'intake-setup');
    const files = readdirSync(folder);
    expect(files).toEqual(expect.arrayContaining(['match.ts', 'stages.ts', 'template.ts']));
    for (const name of files) {
      const source = readFileSync(join(folder, name), 'utf8');
      expect(source, name).not.toMatch(
        /\bnode:|\bfs\b|readFile|readdir|createReadStream|\brequire\s*\(|\bimport\s*\(|\bfetch\s*\(|templates\/|setup\.json/,
      );
    }
  });
});
