// @vitest-environment node
// Every binding stays away from the door (Q41.1508, 1): each file below `platforms/` is read, those of
// later folders too, and each form of an import that the rule names is planted in a text.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { bindingImportProblems, PLATFORMS } from './imports.ts';

const ROOT = fileURLToPath(new URL('../../../../../../', import.meta.url));
const BINDING = `${PLATFORMS}toy/steps.ts`;
const DIRECT = `${PLATFORMS}index.ts`;
const DOOR = '../../transport/index.ts';

describe('the files that exist', () => {
  it('take no value they must not', () => {
    const files = readdirSync(join(ROOT, PLATFORMS), { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(file))
      .map((file) => PLATFORMS + file);
    expect(files).toContain(`${PLATFORMS}raising-list.ts`);
    expect(
      files.flatMap((file) => bindingImportProblems(file, readFileSync(join(ROOT, file), 'utf8'))),
    ).toEqual([]);
  });
});

describe('a file of a binding', () => {
  it.each([
    ['a value', `import { sendWire } from '${DOOR}';`, 'sendWire'],
    ['a value under another name', `import { sendWire as go } from '${DOOR}';`, 'sendWire'],
    ['a name as text', `import { 'sendWire' as go } from '${DOOR}';`, 'sendWire'],
    ['a value beside a type', `import { type SendInput, noteRate } from '${DOOR}';`, 'noteRate'],
    ['what readiness may ask', `import { platformAvailable } from '${DOOR}';`, 'platformAvailable'],
    ['a default', `import door from '${DOOR}';`, 'default'],
    ['a namespace', `import * as door from '${DOOR}';`, '*'],
    ['an import for its effect', `import '${DOOR}';`, '*'],
    ['a re-export', `export { sendWire } from '${DOOR}';`, 'sendWire'],
    ['export *', `export * from '${DOOR}';`, '*'],
    ['export * under a name', `export * as door from '${DOOR}';`, '*'],
    ['a dynamic import', `const f = async () => (await import('${DOOR}')).sendWire;`, '*'],
    ['one with a template', `const f = () => import('${DOOR}');`.replaceAll("'", '`'), '*'],
    ['require', `const door = require('${DOOR}');`, '*'],
    ['require of a module', `const door = module.require('${DOOR}');`, '*'],
    ['require in brackets', `const door = (require)('${DOOR}');`, '*'],
    [
      'require under a type',
      `const door = (require as (from: string) => unknown)('${DOOR}');`,
      '*',
    ],
    ['require with an exclamation mark', `const door = require!('${DOOR}');`, '*'],
    ['require by its text', `const door = module['require']('${DOOR}');`, '*'],
    ['require with a question mark', `const door = require?.('${DOOR}');`, '*'],
    ['import = require', `import door = require('${DOOR}');`, '*'],
  ])('is found with %s', (_, planted, name) => {
    const text = `import { a } from './a.ts';\n${planted}\nexport const b = a;\n`;
    expect(bindingImportProblems(BINDING, text)).toEqual([`${BINDING}: ${name} from ${DOOR}`]);
  });

  it.each([
    '../../transport',
    '../../transport/',
    '../../transport/fake.ts',
    '../../transport/platforms.ts',
    '../../../advertising/transport/page.js',
    '@erp/server/src/advertising/transport/index.ts',
    '../../core/send.ts',
    '../../core/send',
    '../../core/send.ts?again',
    '../../managed/door.ts#again',
    '../../changes/claim.ts',
    '../../changes',
    '../../managed/door.ts',
    '@erp/egress',
    '@erp/egress/testing',
    '../../../../../egress/src/index.ts',
  ])('is found with a value of %s, and free to take a type', (from) => {
    expect(bindingImportProblems(BINDING, `import { x } from '${from}';`)).toEqual([
      `${BINDING}: x from ${from}`,
    ]);
    expect(bindingImportProblems(BINDING, `import type { X } from '${from}';`)).toEqual([]);
  });

  it('is found in a deeper folder and in a tsx file', () => {
    for (const file of [`${PLATFORMS}toy/a/b.ts`, `${PLATFORMS}toy/b.tsx`]) {
      const text = `import { x } from '@erp/egress';`;
      expect(bindingImportProblems(file, text)).toHaveLength(1);
    }
  });

  it('is found when the source of an import cannot be read', () => {
    const hidden = `${BINDING}: an import whose source is not a plain text`;
    for (const source of [
      "'../../trans' + 'port/index.ts'",
      '`../../$' + '{name}/index.ts`',
      'name',
    ])
      for (const call of ['import', 'require'])
        expect(bindingImportProblems(BINDING, `const x = ${call}(${source});`)).toEqual([hidden]);
  });

  it.each([
    ['import type', `import type { SendAnswer } from '${DOOR}';`],
    ['types by name', `import { type SendAnswer, type SendInput as In } from '${DOOR}';`],
    ['a namespace of types', `import type * as door from '${DOOR}';`],
    ['a re-export of types', `export type { SendAnswer } from '${DOOR}';`],
    ['a re-export of a type by name', `export { type SendAnswer } from '${DOOR}';`],
    ['export type *', `export type * from '${DOOR}';`],
    ['import type = require', `import type door = require('${DOOR}');`],
    ['a type in place', `let answer: import('${DOOR}').SendAnswer;`],
    ['typeof', `let door: typeof import('${DOOR}');`],
    ['the rest of the core', `import { defaultStep } from '../../core/steps.ts';`],
    ['the rest of the managed side', `import * as m from '../../managed/settings.ts';`],
    ['names that only look alike', `import { x } from '../transport.ts';\nimport '@erp/egress2';`],
    ['its wire', `export * from '@erp/ads-wire-tiktok';`],
    ['a text', `const name = "import { sendWire } from '${DOOR}'";`],
  ])('may have %s', (_, text) => {
    expect(bindingImportProblems(BINDING, text)).toEqual([]);
  });
});

describe('a file directly in platforms/', () => {
  const taking = (what: string, from = '../transport/index.ts') =>
    bindingImportProblems(DIRECT, `import ${what} from '${from}';`);

  it('takes the two values readiness asks for, and nothing else', () => {
    expect(taking('{ managerOf, platformAvailable as can, type SendAnswer }')).toEqual([]);
    expect(taking('{ managerOf, sendWire }')).toEqual([
      `${DIRECT}: sendWire from ../transport/index.ts`,
    ]);
    expect(taking('* as door')).toHaveLength(1);
    expect(taking('{ platformAvailable }', '../transport/platforms.ts')).toHaveLength(1);
    expect(taking('{ managerOf }', '../transport/fake.ts')).toHaveLength(1);
    for (const from of ['../core/send.ts', '../changes/claim.ts', '../managed/door.ts'])
      expect(taking('{ managerOf }', from)).toHaveLength(1);
    expect(taking('{ managerOf }', '@erp/egress')).toHaveLength(1);
  });
});

it('says nothing about a file elsewhere', () => {
  const text = `import { sendWire } from '../transport/index.ts';`;
  expect(bindingImportProblems('packages/server/src/advertising/core/send.ts', text)).toEqual([]);
});
