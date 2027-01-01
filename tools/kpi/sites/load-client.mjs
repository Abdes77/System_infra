// The visitors of KWS5 (./kws5.mjs) and KWS7 (./kws7.mjs), a process of its own:
// `node tools/kpi/sites/load-client.mjs <json>` with `{ sites }`. What it is asked:
//
//   { known: true, port }                          every known page once; nothing is told of it
//   { load: { seconds, seed }, port, check }       the load of ./load-plan.mjs
//   { list: [{ due, kind, site, host, path }], port, check }   these requests and no others
//
// It answers `{ planned, sent, latestMs, kinds: { <kind>: { times, wrong } } }`.
//
// A request is sent when it is due and not when an earlier one was answered, and its time runs from
// the moment it was due: when the app or this process falls behind, the wait counts. `wrong` is
// everything but a 200 with the page of that very website (without `check` but a 200), by what came
// instead; `times` holds the good ones. The new pages go on from load to load, so none is asked for
// twice.
import { Agent, request } from 'node:http';
import { knownPages, loadOf, nameOf, newPages } from './load-plan.mjs';
import { answering } from './load-processes.mjs';

/** After that long there is no answer any more. */
const MOST_MS = 10_000;

const { sites } = JSON.parse(process.argv[2] ?? '{}');
const nextNew = newPages(sites);
const agent = new Agent({ keepAlive: true });

/** Asks for one page; gives null when it is the right one, else what came instead. */
function ask(port, { host, path }, mark) {
  return new Promise((done) => {
    const options = { agent, host: '127.0.0.1', port, path, headers: { host }, timeout: MOST_MS };
    const asked = request(options, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.once('error', (error) => done(error.code ?? 'cut off'));
      response.once('end', () => {
        if (response.statusCode !== 200) done(String(response.statusCode));
        else done(mark === null || Buffer.concat(chunks).includes(mark) ? null : 'another page');
      });
    });
    asked.once('timeout', () => asked.destroy(Object.assign(new Error(), { code: 'no answer' })));
    asked.once('error', (error) => done(error.code ?? error.message));
    asked.end();
  });
}

/** Sends all of `requests` when they are due, and gives what came of them. */
async function send(requests, port, check) {
  const kinds = {};
  const open = [];
  let latestMs = 0;
  let sent = 0;
  const start = performance.now() + 20;
  for (const { due, kind, ...address } of requests) {
    for (let left = start + due - performance.now(); left > 0; ) {
      await new Promise((go) => setTimeout(go, left));
      left = start + due - performance.now();
    }
    latestMs = Math.max(latestMs, performance.now() - start - due);
    sent += 1;
    kinds[kind] ??= { times: [], wrong: {} };
    const { times, wrong } = kinds[kind];
    const expected = check ? nameOf(address.site) : null;
    open.push(
      ask(port, address, expected).then((other) => {
        if (other === null) times.push(performance.now() - start - due);
        else wrong[other] = (wrong[other] ?? 0) + 1;
      }),
    );
  }
  await Promise.all(open);
  return { sent, latestMs, kinds };
}

answering(async ({ known, load, list, port, check = true }) => {
  if (known) {
    // Some at a time: an app that just started makes its first pages slowly.
    const pages = knownPages(sites);
    const wrong = [];
    const visitor = async () => {
      for (let page = pages.pop(); page !== undefined; page = pages.pop()) {
        const other = await ask(port, page, nameOf(page.site));
        if (other !== null) wrong.push(`${page.host}${page.path}: ${other}`);
      }
    };
    await Promise.all(Array.from({ length: 4 }, visitor));
    if (wrong.length > 0) throw new Error(`${wrong.length} known pages do not come: ${wrong[0]}`);
    return null;
  }
  // Whoever is no website server is asked in vain for a new page, and every page is asked for once.
  const giveNew = check ? nextNew : () => knownPages(sites)[0];
  const requests = list ?? [...loadOf({ sites, ...load, nextNew: giveNew })];
  return { planned: requests.length, ...(await send(requests, port, check)) };
});
