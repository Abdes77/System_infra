// The answers of the outgoing gate's file fake (`responses.json` in its folder) for a browser
// test. A test uses a host and path of its own (`unique()`) and takes its answers out again; the
// other entries of the file are kept.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

const root = join(import.meta.dirname, '..');

/** The fake's folder, as `tools/dev/stack.mjs` gives it to the servers. */
export function egressDir(): string {
  const dir = process.env.FAKE_EGRESS_DIR || '.tmp/egress-e2e';
  return isAbsolute(dir) ? dir : join(root, dir);
}

export interface FakeAnswer {
  status?: number;
  body?: unknown;
}

function read(file: string): Record<string, unknown> {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

/** Written beside the file and moved over it: the server never reads half a file. */
function change(edit: (answers: Record<string, unknown>) => void): void {
  mkdirSync(egressDir(), { recursive: true });
  const file = join(egressDir(), 'responses.json');
  const answers = read(file);
  edit(answers);
  writeFileSync(`${file}.next`, JSON.stringify(answers));
  renameSync(`${file}.next`, file);
}

/** Sets the answers by `<host><path>`. */
export function setAnswers(answers: Record<string, FakeAnswer>): void {
  change((all) => Object.assign(all, answers));
}

/** Takes the answers of these keys out again. */
export function removeAnswers(keys: readonly string[]): void {
  change((all) => {
    for (const key of keys) delete all[key];
  });
}
