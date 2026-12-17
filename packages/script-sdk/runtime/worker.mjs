// The Cloudflare Workers entry (design part 19, 2.6 and 4.1): reads the JSON run request, calls
// `runOnce` of `core.mjs` and answers the result as JSON. Imports nothing else and reads no
// environment.
import { runOnce } from './core.mjs';

// Taken at module load, before any script runs: a script that patches `JSON` or `Response` in
// the isolate cannot rewrite the answer of its run or of a later one (its logs, calls, status).
const stringify = JSON.stringify;
const parse = JSON.parse;
const NativeResponse = Response;

// One run at a time per isolate: concurrent runs would share `globalThis` (the replaced `fetch`
// and `console`), so each request waits for the run before it to finish.
let queue = Promise.resolve();

function serialised(task) {
  const result = queue.then(task, task);
  queue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

const JSON_HEADERS = { 'content-type': 'application/json' };

export default {
  async fetch(request) {
    let body;
    try {
      body = parse(await request.text());
    } catch {
      return new NativeResponse(stringify({ status: 'error', errorCode: 'bad_request' }), {
        status: 400,
        headers: JSON_HEADERS,
      });
    }
    const answer = await serialised(() => runOnce(body));
    return new NativeResponse(stringify(answer), { status: 200, headers: JSON_HEADERS });
  },
};
