// Which calls the home page of a workspace makes, for KWS7 (./kws7.mjs): `node --import tsx
// tools/kpi/sites/kws7-home.mjs <json>` with `{ port, inbox }`. Nobody wrote the list down here: the
// page is loaded once by the runtime's own code (`loadPage`, which the route of the client app waits
// for), with an API that notes each call and passes it on. The last line it prints is the list,
// `[[{ path, body }, …], …]`: what stands in one part is sent at the same time, and a part begins
// when the one before was answered, as in the browser:
//
//  1. who is signed in, and beside it the name, the logo and the colours of the workspace
//     (apps/client/src/api.ts, `meQuery` and `brandingQuery`);
//  2. its configuration (`configQuery`);
//  3. the data of the blocks of the page `/` leads to (apps/client/src/page-data.ts).
import { createRegistry, registerStandardBlocks } from '../../../packages/blocks/src/index.ts';
import {
  createRuntimeQueryClient,
  landingPageOf,
  loadPage,
  lockedPagesOf,
  openablePages,
} from '../../../packages/runtime/src/index.ts';
import { callOf, signIn } from './kws7-people.mjs';

const { port, inbox } = JSON.parse(process.argv[2] ?? '{}');
const send = await signIn({ port, inbox });

const read = async (request) => {
  const { status, text } = await send(request);
  if (status !== 200) throw new Error(`${request.path} answered ${status}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
};

let noted = [];
const failed = [];
/** `api.records.list(input)` and every other procedure, by the names on the way to it. */
const apiAt = (names) =>
  new Proxy(() => {}, {
    get: (_, name) => (typeof name === 'string' ? apiAt([...names, name]) : undefined),
    apply: async (_, __, [input]) => {
      const request = callOf(names.join('.'), input);
      noted.push(request);
      try {
        return (await read(request)).json;
      } catch (error) {
        // The page would show an error of its own and go on; here nothing may be missing.
        failed.push(error.message);
        throw error;
      }
    },
  });
const api = apiAt([]);
const nextPart = () => {
  const part = noted;
  noted = [];
  return part;
};

const colors = { path: '/api/branding/colors' };
const [me] = await Promise.all([api.me.get(), api.branding.get(), read(colors)]);
const first = [...nextPart(), colors];
const { config } = await api.config.resolved();
const second = nextPart();

const registry = createRegistry();
registerStandardBlocks(registry);
const page = landingPageOf(config, { locked: lockedPagesOf(me.shell) });
if (page === undefined) throw new Error('no page opens for the person who is signed in');
const client = createRuntimeQueryClient({ owner: me });
const openable = openablePages(config);
await loadPage({ config, registry, api, openable }, client, `/p/${page}`, me);
const third = nextPart();
if (failed.length > 0) throw new Error(failed.join('\n'));
if (third.length === 0) throw new Error('the home page asked for nothing');
console.log(JSON.stringify([first, second, third]));
process.exit(0);
