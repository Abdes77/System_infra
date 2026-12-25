// @vitest-environment node
// The package is complete: nothing in `src` is left to a later step.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = new URL('../src/', import.meta.url);

describe('packages/automations/src', () => {
  it('holds no body that is not built', () => {
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((file) =>
      file.endsWith('.ts'),
    );
    expect(files).toContain('index.ts');
    const left = files.filter((file) =>
      /not[\s-]?built/i.test(readFileSync(new URL(file, src), 'utf8')),
    );
    expect(left).toEqual([]);
    expect(existsSync(new URL('not-built.ts', src))).toBe(false);
  });
});
