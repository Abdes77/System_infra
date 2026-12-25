// The files of `test/recorded/<key>/`, as text by their names.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RECORDED = dirname(fileURLToPath(import.meta.url));

export function filesOf(key: string): Record<string, string> {
  const dir = join(RECORDED, key);
  const names = existsSync(dir) ? readdirSync(dir) : [];
  return Object.fromEntries(names.map((name) => [name, readFileSync(join(dir, name), 'utf8')]));
}
