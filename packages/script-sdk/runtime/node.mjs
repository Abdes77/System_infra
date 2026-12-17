// The local stand-in's entry (design part 19, 2.6 and 4.1): reads one JSON run request from
// standard input, calls `runOnce` of `core.mjs` and writes the answer as one JSON line on
// standard output. Imports nothing else and reads no environment.
import { runOnce } from './core.mjs';

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);

let answer;
try {
  answer = await runOnce(JSON.parse(Buffer.concat(chunks).toString('utf8')));
} catch {
  answer = { status: 'error', errorCode: 'bad_request', logs: [], calls: 0, hosts: [] };
}

// Exit only after the write is flushed: a pipe would otherwise cut a large answer.
process.stdout.write(`${JSON.stringify(answer)}\n`, () => process.exit(0));
