// The fixtures as tests of the shared modules read them: by file name, as plain JSON.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');

/** `createAd/build-image.json` and its content, for every file of one kind. */
export function fixtureFiles<T>(kind: 'build' | 'answer' | 'error'): [string, T][] {
  return readdirSync(root)
    .sort()
    .flatMap((operation) =>
      readdirSync(join(root, operation))
        .filter((file) => file.startsWith(kind))
        .sort()
        .map((file): [string, T] => {
          const text = readFileSync(join(root, operation, file), 'utf8');
          return [`${operation}/${file}`, JSON.parse(text) as T];
        }),
    );
}
