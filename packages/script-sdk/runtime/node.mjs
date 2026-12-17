// The local stand-in's entry (design part 19, 2.6 and 4.1): reads one JSON run request from
// standard input, calls `runOnce` of `core.mjs` and writes the answer as one JSON line on
// standard output. Imports nothing else and reads no environment.
import { runOnce } from './core.mjs';

// Taken before the script is loaded: a script that patches `JSON` cannot rewrite the answer.
const stringify = JSON.stringify;
const parse = JSON.parse;

const MESSAGE_CHARS = 500;
let answered = false;

/** Writes the one answer line; exits 0 only after the write is flushed (a pipe would cut it). */
function answer(value) {
  if (answered) return;
  answered = true;
  process.stdout.write(`${stringify(value)}\n`, () => process.exit(0));
}

function failed(errorCode, errorMessage) {
  const base = { status: 'error', errorCode, logs: [], calls: 0, hosts: [] };
  return errorMessage === undefined ? base : { ...base, errorMessage };
}

function messageOf(err) {
  try {
    return String(err instanceof Error ? err.message : err).slice(0, MESSAGE_CHARS);
  } catch {
    return 'unknown error';
  }
}

// Node's own process rules would otherwise end the run without an answer, where the Workers
// runtime goes on: a promise rejected with no handler only warns there, so here too; an error
// thrown outside the run's promise (a timer callback) fails the run; a script whose promise can
// never settle (nothing left to wait for) fails the run instead of Node's exit code 13.
process.on('unhandledRejection', () => {});
process.on('uncaughtException', (err) => answer(failed('script_error', messageOf(err))));
process.once('beforeExit', () =>
  answer(failed('script_error', 'the script never finished: nothing left to wait for')),
);

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);

let request;
let valid = true;
try {
  request = parse(Buffer.concat(chunks).toString('utf8'));
} catch {
  valid = false;
}

answer(valid ? await runOnce(request) : failed('bad_request'));
