// Tests of `pnpm bundle:report`'s parser check (docs/design/part-07.md 2.12, part 8 2.24): a file
// of the shell that holds the formula parser (Chevrotain's error class names) makes the report say
// `parserInShell`, and the command exits 1 on it; a lazy chunk with the parser is fine.
import { describe, expect, it } from 'vitest';
import { buildReport, holdsParser, PARSER_MARKERS, table } from '../report.mjs';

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

const reportOf = (files: Record<string, string>) =>
  buildReport(manifest, (f: string) => Buffer.from(files[f] as string));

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
