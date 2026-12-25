// The local stand-in's entry (design part 19, 2.6 and 4.1): reads one JSON run request from
// standard input, calls `runText` of `core.mjs` and writes the answer as one JSON line on
// standard output. Imports nothing else and reads no environment.
import { closeGlobals, failureText, runText } from './core.mjs';

// Taken before the script is loaded: a script that patches them cannot rewrite the answer.
const parse = JSON.parse;
const apply = Reflect.apply;
const { stdout } = process;
const { write } = stdout;
const exit = process.exit;
const concat = Buffer.concat;

// The same globals as at Cloudflare, and Node's `process`: the stand-in is no security boundary, and
// the tests of a script that writes an answer of its own need it.
closeGlobals(['process']);

let answered = false;

/** Writes the one answer line; exits 0 only after the write is flushed (a pipe would cut it). */
function answer(text) {
  if (answered) return;
  answered = true;
  apply(write, stdout, [`${text}\n`, () => apply(exit, process, [0])]);
}

function messageOf(err) {
  try {
    return `${err instanceof Error ? err.message : err}`;
  } catch {
    return 'unknown error';
  }
}

// Node's own process rules would otherwise end the run without an answer, where the Workers
// runtime goes on: a promise rejected with no handler only warns there, so here too; an error
// thrown outside the run's promise (a timer callback) fails the run; a script whose promise can
// never settle (nothing left to wait for) fails the run instead of Node's exit code 13.
process.on('unhandledRejection', () => {});
process.on('uncaughtException', (err) => answer(failureText('script_error', messageOf(err))));
process.once('beforeExit', () =>
  answer(failureText('script_error', 'the script never finished: nothing left to wait for')),
);

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);

let request;
let valid = true;
try {
  request = parse(concat(chunks).toString('utf8'));
} catch {
  valid = false;
}

if (valid) await runText(request, answer);
else answer(failureText('bad_request'));
