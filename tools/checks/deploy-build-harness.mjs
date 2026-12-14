// The launcher of the deploy-build check (TDEPS02): serves one built function the way Vercel's
// Node launcher does (docs/DECISIONS.md, TDEPS01): it reads the function folder's
// `.vc-config.json`, imports its `handler`, and calls the default export as a `(req, res)`
// listener on a plain `http.createServer`, on port 0. It prints `listening <port>` once it
// listens. Only `node:` modules, so it runs from a copy outside the repository under plain node.
// Usage: node --no-experimental-strip-types deploy-build-harness.mjs <function folder>
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const funcDir = resolve(process.argv[2] ?? '.');
const config = JSON.parse(readFileSync(join(funcDir, '.vc-config.json'), 'utf8'));
const mod = await import(pathToFileURL(join(funcDir, config.handler)).href);
const listener = mod.default;
if (typeof listener !== 'function') {
  console.error(`the default export of ${config.handler} is not a (req, res) listener`);
  process.exit(1);
}
const server = createServer((req, res) => {
  Promise.resolve()
    .then(() => listener(req, res))
    .catch((error) => {
      console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    });
});
server.listen(0, '127.0.0.1', () => {
  console.log(`listening ${server.address().port}`);
});
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close();
    process.exit(0);
  });
}
