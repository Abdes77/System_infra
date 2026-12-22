// @vitest-environment node
// Q41.1006: `src/vendor/words.json` holds only what `tools/checks/no-crm-code.mjs` refuses in code,
// and only what the code uses. The check itself decides, over a small tree made for it.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseAst } from 'vitest/node';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const CHECK = fileURLToPath(new URL('../../../tools/checks/no-crm-code.mjs', import.meta.url));
const FILE = join(SRC, 'vendor/words.json');
const words: Record<string, unknown> = existsSync(FILE)
  ? JSON.parse(readFileSync(FILE, 'utf8'))
  : {};

/** What the check says of a code file that holds `text` as a string. */
function verdict(text: string): { refused: boolean; said: string } {
  const root = mkdtempSync(join(tmpdir(), 'vendor-words-'));
  try {
    mkdirSync(join(root, 'packages/a/src'), { recursive: true });
    writeFileSync(join(root, 'packages/a/src/a.ts'), `const a = ${JSON.stringify(text)};\n`);
    const { status, stdout, stderr } = spawnSync(process.execPath, [CHECK, root], {
      encoding: 'utf8',
    });
    return { refused: status === 1, said: `${stdout}${stderr}` };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** The `<key>` of each `words.<key>` in the code; a comment is no use. */
function keysUsed(source: string): string[] {
  const found: string[] = [];
  JSON.stringify(parseAst(source, { lang: 'ts' }), (_, node) => {
    if (node?.type === 'MemberExpression' && !node.computed && node.object?.name === 'words') {
      found.push(node.property.name);
    }
    return typeof node === 'bigint' ? `${node}` : node;
  });
  return found;
}

describe('src/vendor/words.json', () => {
  it('holds only values the check refuses in code', () => {
    for (const [key, value] of Object.entries(words)) {
      expect(typeof value, key).toBe('string');
      const { refused, said } = verdict(String(value));
      expect(refused, key).toBe(true);
      expect(said, key).toMatch(/packages\/a\/src\/a\.ts:1: the word ".+" in a string/);
    }
  });

  it('holds only keys the code uses', () => {
    const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' });
    const code = files.filter((f) => f.endsWith('.ts'));
    const used = code.flatMap((f) => keysUsed(readFileSync(join(SRC, f), 'utf8')));
    expect(Object.keys(words).filter((key) => !used.includes(key))).toEqual([]);
  });
});

describe('the two proofs', () => {
  it('see a value the check accepts', () => {
    expect(verdict('urn:li:organization:')).toMatchObject({ refused: false });
    expect(verdict('VISIT_COMPANY_WEBSITE')).toMatchObject({ refused: false });
  });

  it('see a key that only a comment or a string names', () => {
    const source = "// words.a\nconst x = 'words.b'; const y = f(words.c) + other.d;";
    expect(keysUsed(source)).toEqual(['c']);
  });
});
