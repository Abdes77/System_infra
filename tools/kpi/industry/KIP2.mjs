// KIP2 of part 48: places with an industry's word outside the packs. It runs the check
// `neutral-words` and counts the places it prints. A check that no longer bites, or that read too
// few files, is no reading.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

export const id = 'KIP2';
export const track = 'TIP1';
export const title = 'Industry words outside packs';
export const figures = [
  { key: 'words', says: 'places with an industry word that no exception names', atMost: 0 },
];

/** A success over fewer files than this did not read the repository. */
const LEAST_FILES = 2000;
const CHECK = ['tools', 'checks', 'neutral-words.mjs'];
const FIXTURE = ['tools', 'checks', 'fixtures', 'neutral-words', 'identifier'];

/** `<file>:<line>: "<word>" (…)`, indented as `finish` writes it; line 0 is a hit in a path. */
const PLACE = /^ {2}(\S.*?:\d+: ".+" \(.+)$/;
const SUCCESS = /^neutral-words ok: (\d+) files, (\d+) exceptions$/m;

/**
 * What the check said, from all it printed and its exit code (null: ended by a signal):
 * `{ words: 0, files, exceptions, places: [] }` or `{ words, places }`. Anything else throws.
 */
export function readOutput(text, status) {
  const places = text
    .split(/\r?\n/)
    .map((line) => PLACE.exec(line)?.[1])
    .filter(Boolean);
  if (status === 0) {
    const success = SUCCESS.exec(text);
    if (success !== null && places.length === 0) {
      return { words: 0, files: Number(success[1]), exceptions: Number(success[2]), places };
    }
    throw new Error('neutral-words ended with 0 without its line of success');
  }
  if (status === 1 && places.length > 0) return { words: places.length, places };
  const code = `ended with ${status}${places.length === 0 ? ' and no place' : ''}`;
  const end = status === null ? 'was ended by a signal' : code;
  throw new Error(`neutral-words ${end}: ${text.trim().slice(-200)}`);
}

function runCheck(root, args) {
  const done = spawnSync(process.execPath, [join(root, ...CHECK), ...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (done.error) throw done.error;
  return { text: `${done.stdout}\n${done.stderr}`, status: done.status };
}

export async function measure({ root }) {
  const probe = runCheck(root, [join(root, ...FIXTURE)]);
  let isBiting = false;
  try {
    isBiting = readOutput(probe.text, probe.status).words > 0;
  } catch {
    // Said below.
  }
  if (!isBiting) throw new Error('neutral-words no longer finds the word of its fixture');

  const run = runCheck(root, []);
  const { words, files, exceptions, places } = readOutput(run.text, run.status);
  if (words > 0) return { values: { words }, detail: places.slice(0, 5).join('; ') };
  if (files < LEAST_FILES) {
    throw new Error(`neutral-words read ${files} files, fewer than ${LEAST_FILES}`);
  }
  return { values: { words }, detail: `${files} files, ${exceptions} exceptions` };
}
