import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../src');
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.ts'))
  .map((f) => join(SRC, f));

/** The files a file imports or passes on with a value; `import type` is gone at run time. */
const importsOf = (text: string, file: string): string[] =>
  [...text.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^;'"]*?\sfrom\s+)?'(\.[^']+)'/gm)].map(
    (m) => resolve(dirname(file), m[1] as string),
  );

/** What a file reaches over its imports; with itself in it, it stands in a circle. */
function reaches(graph: ReadonlyMap<string, readonly string[]>, from: string): Set<string> {
  const seen = new Set<string>();
  const todo = [...(graph.get(from) ?? [])];
  for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
    if (seen.has(next)) continue;
    seen.add(next);
    todo.push(...(graph.get(next) ?? []));
  }
  return seen;
}

/**
 * A module with a top-level await that stands in a circle of imports makes a bundle of esbuild wait
 * for itself and end with code 13 (seen in the worker of tools/kpi/payments.mjs, 25 December 2026).
 */
describe('the import circles of packages/db', () => {
  const texts = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]));
  const graph = new Map([...texts].map(([f, text]) => [f, importsOf(text, f)]));
  /** A command: it awaits when it is the file that was started. */
  const commands = files.filter((f) => /^if \(.*process\.argv\[1\]/m.test(texts.get(f) ?? ''));

  it('reads the imports: the migrator is a command and reaches the dated parts', () => {
    expect(commands.map((f) => relative(SRC, f))).toContain('migrate.ts');
    expect(reaches(graph, join(SRC, 'migrate.ts'))).toContain(join(SRC, 'dated-parts.ts'));
    const circle = new Map([
      ['a', ['b']],
      ['b', ['a']],
    ]);
    expect(reaches(circle, 'a')).toContain('a');
  });

  it('a command stands only in the one circle that is known', () => {
    const circles = commands.flatMap((f) => {
      const others = [...reaches(graph, f)].filter((g) => g !== f && reaches(graph, g).has(f));
      return others.map((g) => `${relative(SRC, f)} and ${relative(SRC, g)}`);
    });
    // The migrator runs the generated phase, which uses the migrator's helpers. No app imports
    // that phase first, so no bundle waits on it.
    expect(circles).toEqual(['migrate.ts and generated/apply.ts']);
  });
});
