// @vitest-environment node
// The public surface of @erp/posts: exactly these values and types, each named in an export clause of
// `src/index.ts`, no other export form, three entries, no workspace dependency and
// `"sideEffects": false`. A step that adds a name or an entry adds it here.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as posts from '../src/index.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const VALUES = [
  'FIGURE_KEYS',
  'NEEDS_YES_HOURS',
  'NETWORKS',
  'NOTHING_PREPARED',
  'NO_ACCOUNT_FACTS',
  'OUR_LIMITS',
  'POST_KINDS',
  'POST_ISSUE_CODES',
  'POST_STATES',
  'TARGET_MOVES',
  'TARGET_STATES',
  'checkPost',
  'checkPostKind',
  'countText',
  'fitText',
  'formOf',
  'needsYesMark',
  'nextTarget',
  'normalText',
  'partsOf',
  'postState',
  'rulesOf',
  'shapesFor',
  'slotRoom',
  'slotsBetween',
];

const TYPES = [
  'AccountFacts',
  'AskType',
  'ByForm',
  'ChannelRules',
  'CheckChannel',
  'CheckContext',
  'CheckedAsk',
  'CheckedClaim',
  'CommentNotice',
  'CommentWire',
  'CountWay',
  'FigureKey',
  'FigureRow',
  'FitParts',
  'FitResult',
  'FoundAccount',
  'FoundComment',
  'IssuePlace',
  'KindIssue',
  'LanguageMap',
  'LinkWay',
  'LookAnswer',
  'LookPost',
  'MediaFacts',
  'MediaKind',
  'MediaPart',
  'Network',
  'OnceWay',
  'PartRules',
  'PictureRules',
  'PlanDoc',
  'PlanEntry',
  'PostAsk',
  'PostChannel',
  'PostChoice',
  'PostClaim',
  'PostDoc',
  'PostForm',
  'PostIssue',
  'PostIssueCode',
  'PostKind',
  'PostState',
  'PostWire',
  'Prepared',
  'PublishAnswer',
  'RuleSource',
  'SendMedia',
  'SendPlan',
  'Shape',
  'ShapeProblem',
  'ShapeWishes',
  'TargetMove',
  'TargetState',
  'VideoRules',
  'WireAccount',
  'WireAnswer',
  'WireError',
  'WireErrorClass',
  'WirePage',
  'WireRequest',
  'WireResponse',
  'WireSecretName',
  'WireWait',
];

/** The names of the two entries for the pretended networks. */
const STAND_IN: Readonly<Record<string, { values: string[]; types: string[] }>> = {
  'stand-in/index.ts': {
    values: ['createPretendedNetwork', 'pretendedWire'],
    types: [
      'FaultKind',
      'PretendedAccount',
      'PretendedNetwork',
      'PretendedOp',
      'PretendedOptions',
      'StandingPost',
    ],
  },
  'stand-in/contract.ts': { values: ['wireCases'], types: ['WireStage'] },
};

/** `source` without its comments. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

const CLAUSE = /\bexport\s+(type\s+)?\{([^}]*)\}\s*from\s*'[^']*'\s*;/g;

/** The names in the export clauses of `source`; a `type` before the clause or the name makes a type. */
function exportedNames(source: string): { values: string[]; types: string[] } {
  const values: string[] = [];
  const types: string[] = [];
  for (const [, type, names = ''] of withoutComments(source).matchAll(CLAUSE)) {
    for (const entry of names.split(',').map((name) => name.trim())) {
      if (entry === '') continue;
      const name = entry.replace(/^type\s+/, '').replace(/^.*\sas\s+/, '');
      (type || entry.startsWith('type ') ? types : values).push(name);
    }
  }
  return { values: values.sort(), types: types.sort() };
}

describe('the public surface of @erp/posts', () => {
  const source = readFileSync(join(pkgRoot, 'src/index.ts'), 'utf8');
  const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));

  it('names exactly these values and types', () => {
    const { values, types } = exportedNames(source);
    expect(values).toEqual([...VALUES].sort());
    expect(types).toEqual([...TYPES].sort());
  });

  it('has exactly these values at run time', () => {
    expect(Object.keys(posts).sort()).toEqual([...VALUES].sort());
  });

  it('holds nothing but named export clauses, one for each file', () => {
    expect(withoutComments(source).replace(CLAUSE, '').trim()).toBe('');
    const files = [...source.matchAll(/from '([^']+)'/g)].map(([, file]) => file);
    expect(new Set(files).size).toBe(files.length);
  });

  it('hands on nothing of the pretended networks', () => {
    expect(withoutComments(source)).not.toContain('stand-in');
  });

  it('has exactly the named exports in the entries of the pretended networks', async () => {
    const index = readFileSync(join(pkgRoot, 'src/stand-in/index.ts'), 'utf8');
    expect(exportedNames(index)).toEqual(STAND_IN['stand-in/index.ts']);
    expect(withoutComments(index).replace(CLAUSE, '').trim()).toBe('');
    expect(Object.keys(await import('../src/stand-in/index.ts')).sort()).toEqual(
      STAND_IN['stand-in/index.ts']?.values,
    );
    const contract = readFileSync(join(pkgRoot, 'src/stand-in/contract.ts'), 'utf8');
    const declared = (pattern: RegExp) =>
      [...withoutComments(contract).matchAll(pattern)].map(([, name]) => name).sort();
    expect(declared(/^export (?:interface|type) (\w+)/gm)).toEqual(
      STAND_IN['stand-in/contract.ts']?.types,
    );
    expect(declared(/^export (?!interface|type)\w+ (\w+)/gm)).toEqual(
      STAND_IN['stand-in/contract.ts']?.values,
    );
    expect(Object.keys(await import('../src/stand-in/contract.ts'))).toEqual(
      STAND_IN['stand-in/contract.ts']?.values,
    );
  });

  it('has these three entries and "sideEffects": false', () => {
    expect(pkg.name).toBe('@erp/posts');
    expect(pkg.private).toBe(true);
    expect(pkg.type).toBe('module');
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.exports).toEqual({
      '.': './src/index.ts',
      './stand-in': './src/stand-in/index.ts',
      './stand-in/contract': './src/stand-in/contract.ts',
    });
  });

  it('depends on no workspace package, and at run time on these four alone', () => {
    expect(pkg.dependencies).toEqual({
      '@date-fns/tz': 'catalog:',
      'emoji-regex': 'catalog:',
      tlds: 'catalog:',
      zod: 'catalog:',
    });
    expect(pkg).not.toHaveProperty('peerDependencies');
    expect(Object.keys(pkg.devDependencies).filter((name) => name.startsWith('@erp/'))).toEqual([]);
  });
});
