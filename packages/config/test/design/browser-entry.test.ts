// The browser entry of design packs imports no zod and not the schema (K6: shell size).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const dir = new URL('../../src/design/', import.meta.url);

describe('@erp/config/design browser entry', () => {
  it.each(['types.ts', 'grammar.ts', 'registry.ts', 'apply.ts', 'index.ts'])(
    '%s imports no zod or schema',
    (file) => {
      const source = readFileSync(new URL(file, dir), 'utf8');
      const specifiers = [...source.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map(
        (m) => m[1],
      );
      if (file === 'index.ts') expect(specifiers).toContain('./registry.ts');
      for (const s of specifiers) {
        expect(s, `${file} imports ${s}`).not.toMatch(/zod|schema/);
      }
    },
  );
});
