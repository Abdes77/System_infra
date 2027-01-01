// Tests of `pnpm bundle:report`'s parser check (docs/design/part-07.md 2.12, part 8 2.24): a file
// of the shell that holds the formula parser (Chevrotain's error class names) makes the report say
// `parserInShell`, and the command exits 1 on it; a lazy chunk with the parser is fine. The same for
// the descriptions of the feature keys (`featureTextsInShell`), for the code reader
// (`readerInShell`) and for the definitions of the standard blocks (`blocksInShell`).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FEATURES } from '../../../packages/config/src/features.ts';
import {
  BLOCKS_MARKER,
  buildReport,
  COMPONENT_MARKER,
  featureTexts,
  holdsParser,
  holdsText,
  PARSER_MARKERS,
  READER_MARKERS,
  table,
} from '../report.mjs';

const manifest = {
  'index.html': {
    file: 'assets/index.js',
    isEntry: true,
    css: ['assets/index.css'],
    imports: ['vendor.js'],
    dynamicImports: ['builder.js'],
  },
  'vendor.js': { file: 'assets/vendor.js' },
  'builder.js': { file: 'assets/builder.js', isDynamicEntry: true },
};

const reportOf = (files: Record<string, string>, texts: string[] = []) =>
  buildReport(manifest, (f: string) => Buffer.from(files[f] as string), texts);

const plain = {
  'assets/index.js': 'console.log("shell")',
  'assets/vendor.js': 'export const x = 1;',
  'assets/index.css': '.a{color:red}',
  'assets/builder.js': 'class NoViableAltException extends Error {}',
};

describe('the formula parser in the client shell', () => {
  it('knows the parser by the class names of its recognition errors', () => {
    expect(PARSER_MARKERS).toEqual(['MismatchedTokenException', 'NoViableAltException']);
    for (const marker of PARSER_MARKERS) {
      expect(holdsParser(Buffer.from(`var a=class ${marker} extends Error{}`))).toBe(true);
    }
    expect(holdsParser(Buffer.from('var a=class Mismatched extends Error{}'))).toBe(false);
  });

  it('a parser in a lazy chunk only is not in the shell', () => {
    const report = reportOf(plain);
    expect(report.parserInShell).toBe(false);
    expect(report.parserFiles).toEqual([]);
    expect(table(report)).toContain('The formula parser is not in the shell.');
  });

  it.each([
    ['the entry', 'assets/index.js', 'MismatchedTokenException'],
    ['a static import', 'assets/vendor.js', 'NoViableAltException'],
  ])('a parser in %s is in the shell', (_what, file, marker) => {
    const report = reportOf({ ...plain, [file]: `class ${marker} extends Error {}` });
    expect(report.parserInShell).toBe(true);
    expect(report.parserFiles).toEqual([file]);
    expect(table(report)).toContain(`The formula parser is in the shell: ${file}`);
  });

  it('a stylesheet is never taken for the parser', () => {
    const report = reportOf({ ...plain, 'assets/index.css': '.MismatchedTokenException{}' });
    expect(report.parserInShell).toBe(false);
  });
});

describe('the code reader in the client shell', () => {
  it('knows the component by a text it asks for, whole in its code and nowhere in a catalog', () => {
    const read = (file: string) => readFileSync(join(process.cwd(), 'packages', file), 'utf8');
    expect(read('ui/src/components/code-reader/CodeField.tsx')).toContain(
      `t('${COMPONENT_MARKER}')`,
    );
    expect(read('i18n/locales/en.json')).not.toContain(COMPONENT_MARKER);
  });

  it.each([
    ['component', COMPONENT_MARKER],
    ...READER_MARKERS.map((marker) => ['package', marker]),
  ])(
    'its %s in a lazy chunk or a stylesheet is not in the shell, in a file of the shell it is',
    (_part, marker) => {
      const code = `t("${marker}")`;
      const lazy = reportOf({ ...plain, 'assets/builder.js': code, 'assets/index.css': marker });
      expect(lazy.readerInShell).toBe(false);
      expect(lazy.readerFiles).toEqual([]);
      expect(table(lazy)).toContain('The reader of bar and QR codes is not in the shell.');
      for (const file of ['assets/index.js', 'assets/vendor.js']) {
        const report = reportOf({ ...plain, [file]: code });
        expect(report.readerInShell).toBe(true);
        expect(report.readerFiles).toEqual([file]);
        expect(table(report)).toContain(`The reader of bar and QR codes is in the shell: ${file}`);
      }
    },
  );
});

describe('the descriptions of the feature keys in the client shell', () => {
  it('reads every description from the one list of them', async () => {
    expect(await featureTexts()).toEqual(FEATURES.map((f) => f.description));
  });

  it('finds each description, however the minifier quoted it', async () => {
    const texts = await featureTexts();
    for (const { description } of FEATURES) {
      const inSingle = `'${description.replaceAll("'", "\\'")}'`;
      for (const written of [`\`${description}\``, JSON.stringify(description), inSingle]) {
        expect(holdsText(Buffer.from(`var a=[${written}]`), texts), written).toBe(true);
      }
    }
    const keys = JSON.stringify(FEATURES.map((f) => f.key));
    expect(holdsText(Buffer.from(`var a=${keys}`), texts)).toBe(false);
  });

  it.each([
    ['the entry', 'assets/index.js'],
    ['a static import', 'assets/vendor.js'],
  ])('one description in %s is in the shell', async (_what, file) => {
    const text = JSON.stringify(FEATURES.at(-1)?.description);
    const report = reportOf({ ...plain, [file]: `var a=${text}` }, await featureTexts());
    expect(report.featureTextsInShell).toBe(true);
    expect(report.featureTextFiles).toEqual([file]);
    expect(table(report)).toContain(`Descriptions of feature keys are in the shell: ${file}`);
  });

  it('a description in a lazy chunk only is not in the shell', async () => {
    const text = JSON.stringify(FEATURES[0].description);
    const report = reportOf({ ...plain, 'assets/builder.js': text }, await featureTexts());
    expect(report.featureTextsInShell).toBe(false);
    expect(report.featureTextFiles).toEqual([]);
    expect(table(report)).toContain('The descriptions of the feature keys are not in the shell.');
  });
});

describe('the definitions of the standard blocks in the client shell', () => {
  it('the marker is what the settings of the block tabs name', () => {
    const source = readFileSync('packages/blocks/src/blocks/tabs/settings.ts', 'utf8');
    expect(source).toContain(`'records:${BLOCKS_MARKER}'`);
  });

  it.each([
    ['the entry', 'assets/index.js'],
    ['a static import', 'assets/vendor.js'],
  ])('the definitions in %s are in the shell', (_what, file) => {
    const report = reportOf({ ...plain, [file]: `var a="records:${BLOCKS_MARKER}"` });
    expect(report.blocksInShell).toBe(true);
    expect(report.blockFiles).toEqual([file]);
    expect(table(report)).toContain(
      `The definitions of the standard blocks are in the shell: ${file}`,
    );
  });

  it('the definitions in a lazy chunk only are not in the shell', () => {
    const report = reportOf({
      ...plain,
      'assets/builder.js': `var a="records:${BLOCKS_MARKER}"`,
    });
    expect(report.blocksInShell).toBe(false);
    expect(report.blockFiles).toEqual([]);
    expect(table(report)).toContain('The definitions of the standard blocks are not in the shell.');
  });
});
