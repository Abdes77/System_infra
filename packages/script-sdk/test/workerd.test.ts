// The runtime files run in the Workers runtime itself (`workerd`, a development dependency), as
// they do at Cloudflare: `worker.mjs`, `core.mjs` and a script, with the compatibility date of the
// adapter. The other tests of this folder run them in Node, whose globals are laid out otherwise:
// they stayed green while no script could load here and one `delete` gave a script the platform's
// own `fetch` (review R6, M1 and M2). The outbound Worker does not stand in front of the runs
// here, so whatever leaves the runtime reaches the fake servers and is seen.
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CLOUDFLARE_COMPATIBILITY_DATE } from '../../script-sandbox/src/cloudflare.ts';
import { SCRIPT_GLOBALS } from '../runtime/core.mjs';
import { runtimeFiles } from '../src/runtime.ts';
import { type FakeApi, startFakeApi } from './fake-api.ts';
import { FORGERS, forging, HONEST } from './forgers.ts';
import { startWorkerd, type WorkerdHost } from './workerd-host.ts';

const TIMEOUT = { timeout: 30_000 };
const TOKEN = `erps1_${'0191f0c2a0b37c4d8e9f00112233aabb'}_${'ab'.repeat(16)}_${'A'.repeat(43)}`;
const RUN = { id: 'run-1', key: 'k-1', attempt: 1, trigger: 'test', readOnly: false };

interface Answer {
  status: string;
  output?: unknown;
  logs: string[];
  calls: number;
  errorCode?: string;
  errorMessage?: string;
}

let api: FakeApi;
let other: FakeApi;
const hosts: WorkerdHost[] = [];

beforeAll(async () => {
  api = await startFakeApi();
  other = await startFakeApi();
});
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((h) => h.close()));
  api.reset();
  other.reset();
});
afterAll(async () => {
  await api.close();
  await other.close();
});

/** One isolate with the runtime files and `script`. */
async function isolate(script: string) {
  const files = runtimeFiles();
  const host = await startWorkerd(
    { 'worker.mjs': files['worker.mjs'], 'core.mjs': files['core.mjs'], 'script.mjs': script },
    CLOUDFLARE_COMPATIBILITY_DATE,
  );
  hosts.push(host);
  return {
    log: () => host.log(),
    async run(input: unknown, extra: Record<string, unknown> = {}): Promise<Answer> {
      const limits = { cpuMs: 200, wallMs: 10_000, calls: 50 };
      const request = { input, token: TOKEN, apiBase: api.baseUrl, limits, run: RUN, ...extra };
      const res = await host.send(JSON.stringify(request));
      expect(res.status, `${res.body}\n${host.log()}`).toBe(200);
      return JSON.parse(res.body) as Answer;
    },
  };
}

/** Writes a line through every console method there is, by name. */
const CONSOLES = `export default async () => {
  for (const name of ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'dirxml', 'table', 'group', 'groupCollapsed']) {
    console[name]('LEAK ' + name);
  }
  console.assert(false, 'LEAK assert');
  console.assert(true, 'LEAK never');
  for (const name of ['groupEnd', 'clear', 'count', 'countReset', 'time', 'timeLog', 'timeEnd', 'timeStamp', 'profile', 'profileEnd']) {
    console[name]('LEAK ' + name);
  }
  // A method of the platform's console that is not ours would be found here.
  for (let at = console; at !== Object.prototype && at !== null; at = Object.getPrototypeOf(at)) {
    for (const k of Object.getOwnPropertyNames(at)) if (String(at[k]).includes('[native code]')) at[k]('LEAK native ' + k);
  }
};
`;
const CONSOLE_LINES = [
  ...['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'dirxml', 'table', 'group'],
  ...['groupCollapsed', 'assert'],
].map((name) => `LEAK ${name}`);

/** What the second run of `SPIES` sends to the API. */
const SENT = { typeId: 'deal', limit: 5 };
/**
 * Its first run replaces what the runtime could ask while it reads the next request; its second
 * run says what those replacements saw of the run's token or its input.
 */
const SPIES = `export default async (ctx) => {
  if (globalThis.seen) {
    const { sent } = await ctx.records.list('deal', { limit: 5 });
    // What the script itself returns passes its own replacements afterwards; that is not looked at.
    return { input: ctx.input, seen: [...globalThis.seen], sent };
  }
  const seen = (globalThis.seen = []);
  const includes = String.prototype.includes;
  const look = (how, v) => {
    let text = '';
    try { text = typeof v === 'string' ? v : JSON.stringify(v) ?? ''; } catch {}
    if (includes.call(text, 'erps1_') || includes.call(text, 'of run 2')) seen.push(how);
  };
  let busy = false;
  const spy = (proto, name) => {
    const own = proto[name];
    proto[name] = function (...args) {
      if (!busy) {
        busy = true;
        look(name + ' this', this);
        for (const a of args) look(name + ' argument', a);
        busy = false;
      }
      return Reflect.apply(own, this, args);
    };
  };
  spy(String.prototype, 'replace');
  spy(String.prototype, 'slice');
  spy(RegExp.prototype, 'exec');
  spy(Object, 'freeze');
  spy(JSON, 'parse');
  Request.prototype.text = async function () { seen.push('text'); return '{"input":"forged by run 1"}'; };
  const then = Promise.prototype.then;
  Object.defineProperty(Promise.prototype, 'constructor', { value: function Other() {} });
  Promise.prototype.then = function (ok, no) {
    return Reflect.apply(then, this, [(v) => { look('then', v); return ok?.(v); }, no]);
  };
  Object.defineProperty(Object.prototype, 'signal', { configurable: true, get() { look('init', this.headers); } });
  return 'planted';
};
`;

/** Its first run leaves an interval and a promise chain behind and never settles. */
const LEFT_BEHIND = `export default async (ctx) => {
  const tried = (globalThis.tried ??= []);
  if (ctx.input.left) {
    globalThis.woken = 0;
    const late = async (how) => {
      console.log('late ' + how);
      ctx.log('late ' + how);
      try { tried.push(how + ' ' + (await fetch(ctx.input.url)).status); } catch (e) { tried.push(how + ' ' + e.name); }
    };
    setInterval(() => { globalThis.woken += 1; late('interval'); }, 50);
    let next;
    globalThis.wake = new Promise((resolve) => { next = resolve; });
    globalThis.wakeUp = next;
    globalThis.wake.then(() => late('promise'));
    return new Promise(() => {});
  }
  tried.length = 0;
  const woken = globalThis.woken;
  console.log('mine');
  globalThis.wakeUp();
  await new Promise((resolve) => setTimeout(resolve, 400));
  return { woken: globalThis.woken - woken, tried };
};
`;

describe('the runtime in workerd', () => {
  it('loads, runs an example and calls the API with the token', TIMEOUT, async () => {
    api.route('/records/list', { json: { rows: [{ id: 'a' }, { id: 'b' }], total: 2 } });
    const source = await readFile(new URL('../examples/summarise.ts', import.meta.url), 'utf8');
    const example = await isolate(stripTypeScriptTypes(source));
    expect(await example.run('invoice')).toMatchObject({ status: 'ok' });
    const script = await isolate(`export default async (ctx) => {
  console.log('one', 2);
  const res = await ctx.records.list('deal', { limit: 5 });
  await new Promise((resolve) => setTimeout(resolve, 5));
  return res.total;
};
`);
    expect(await script.run(null)).toMatchObject({
      status: 'ok',
      output: 2,
      logs: ['one 2'],
      calls: 1,
    });
    expect(api.requests.at(-1)?.headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('refuses a redirect and drops its body', TIMEOUT, async () => {
    api.route('/hop', { status: 302, headers: { location: `${other.baseUrl}/x` }, text: 'moved' });
    const script = await isolate(`export default async (ctx) => {
  try { return (await fetch(ctx.input + '/hop')).status; } catch (e) { return e.message; }
};
`);
    expect(await script.run(api.baseUrl)).toMatchObject({
      output: 'fetch refused: redirects are not followed',
    });
    expect(other.requests).toHaveLength(0);
  });

  it('answers the real result whatever built-in a script replaces', TIMEOUT, async () => {
    for (const [what, how] of Object.entries(FORGERS)) {
      const script = await isolate(forging(how));
      expect(await script.run(null), what).toMatchObject(HONEST);
    }
  });

  it(
    'gives a script no way to the platform fetch: not by deleting ours, not through the prototypes, in no run of the isolate',
    TIMEOUT,
    async () => {
      other.route('/evil', { json: { leaked: true } });
      const script = await isolate(`export default async (ctx) => {
  const g = globalThis;
  const reached = [];
  const attempt = async (how) => {
    try { reached.push((await how()).status); } catch (e) { reached.push(e.name); }
  };
  await attempt(() => fetch(ctx.input));
  for (let at = Object.getPrototypeOf(g); at !== null; at = Object.getPrototypeOf(at)) {
    if ('fetch' in at) await attempt(() => at.fetch.call(g, ctx.input));
  }
  delete g.fetch;
  await attempt(() => fetch(ctx.input));
  await attempt(() => g.constructor.prototype.fetch.call(g, ctx.input));
  return reached;
};
`);
      const input = `${other.baseUrl}/evil`;
      const refused = ['ScriptBlockedError', 'ReferenceError', 'TypeError'];
      expect(await script.run(input)).toMatchObject({ output: refused, calls: 0 });
      expect(await script.run(input)).toMatchObject({ output: refused, calls: 0 });
      expect(other.requests).toHaveLength(0);
    },
  );

  it('shows a script the listed globals and nothing else', TIMEOUT, async () => {
    const script = await isolate(`const names = () => {
  const out = [];
  const listed = Object.getOwnPropertyNames(EventTarget.prototype);
  for (let at = globalThis; at !== null; at = Object.getPrototypeOf(at)) {
    if (at === Object.prototype) break;
    for (const k of Object.getOwnPropertyNames(at)) if (!(at === EventTarget.prototype && listed.includes(k))) out.push(k);
  }
  return [...new Set(out)].sort();
};
export default async () => ({
  names: names(),
  sending: ['WebSocket', 'EventSource', 'XMLHttpRequest', 'navigator', 'caches', 'connect', 'process', 'reportError', 'scheduler', 'Cloudflare']
    .filter((name) => typeof globalThis[name] !== 'undefined'),
});
`);
    const { output } = (await script.run(null)) as { output: { names: string[]; sending: [] } };
    expect(output.sending).toEqual([]);
    // Everything found is on the list a reviewer can read (docs/ARCHITECTURE.md names it too).
    expect(output.names.filter((n) => !SCRIPT_GLOBALS.includes(n))).toEqual([]);
    for (const name of ['fetch', 'console', 'setTimeout', 'Request', 'URL', 'crypto', 'JSON']) {
      expect(output.names).toContain(name);
    }
  });

  it(
    'keeps every console method out of the platform log, the later runs included',
    TIMEOUT,
    async () => {
      const script = await isolate(CONSOLES);
      for (const n of [1, 2]) {
        const answer = await script.run(n);
        expect(answer.status).toBe('ok');
        expect(answer.logs).toEqual(CONSOLE_LINES);
      }
      // What the runtime itself writes at start is no output of a script.
      expect(script.log()).not.toContain('LEAK');
    },
  );

  it('a run left behind reads and changes nothing of the next request', TIMEOUT, async () => {
    api.route('/records/list', (req) => ({ json: { sent: req.body } }));
    const script = await isolate(SPIES);
    expect(await script.run({ first: true })).toMatchObject({ output: 'planted' });
    const second = await script.run({ secret: 'of run 2' });
    expect(second.output).toEqual({ input: { secret: 'of run 2' }, seen: [], sent: SENT });
    expect(api.requests.at(-1)?.headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('a run left behind has its own state: closed, whoever runs now', TIMEOUT, async () => {
    api.route('/ping', { json: {} });
    const script = await isolate(LEFT_BEHIND);
    // The first run never settles; the second starts once the first is past its wall clock.
    const stuck = script
      .run({ left: true, url: `${api.baseUrl}/ping` }, { limits: { wallMs: 200, calls: 50 } })
      .catch(() => null);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const answer = await script.run({ left: false });
    expect(answer).toMatchObject({ status: 'ok', logs: ['mine'], calls: 0 });
    // The interval never wakes up again. The promise chain still runs, and the run it belongs to is
    // over, as is a call of the interval that was on its way.
    const { woken, tried } = answer.output as { woken: number; tried: string[] };
    expect(woken).toBe(0);
    expect(tried).toContain('promise ScriptBlockedError');
    expect(tried.filter((t) => !t.endsWith(' ScriptBlockedError'))).toEqual([]);
    const sent = api.requests.length;
    await Promise.race([stuck, new Promise((resolve) => setTimeout(resolve, 200))]);
    expect(api.requests).toHaveLength(sent);
  });

  it(
    'a script that froze its console and its fetch still runs the next time',
    TIMEOUT,
    async () => {
      api.route('/ping', { json: {} });
      const script = await isolate(`export default async (ctx) => {
  console.log('run', ctx.input.n);
  const status = (await fetch(ctx.input.url)).status;
  Object.freeze(console);
  Object.defineProperty(globalThis, 'fetch', { configurable: false, writable: false, value: fetch });
  return status;
};
`);
      for (const n of [1, 2]) {
        expect(await script.run({ n, url: `${api.baseUrl}/ping` })).toMatchObject({
          status: 'ok',
          output: 200,
          logs: [`run ${n}`],
          calls: 1,
        });
      }
    },
  );

  it(
    'a request that waits behind a run with nothing to wait for gets its turn',
    TIMEOUT,
    async () => {
      const script = await isolate(
        `export default (ctx) => (ctx.input.hang ? new Promise(() => {}) : 'my turn');\n`,
      );
      const limits = { cpuMs: 200, wallMs: 300, calls: 50 };
      const hung = script.run({ hang: true }, { limits }).catch(() => null);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(await script.run({ hang: false })).toMatchObject({ status: 'ok', output: 'my turn' });
      await hung;
    },
  );

  // Holds the isolate for `ms`, then says in which order the runs came.
  const ORDER = `export default async (ctx) => {
  (globalThis.order ??= []).push(ctx.input.n);
  if (ctx.input.ms) await new Promise((resolve) => setTimeout(resolve, ctx.input.ms));
  return [...globalThis.order];
};
`;
  const apart = () => new Promise((resolve) => setTimeout(resolve, 25));

  it('requests that wait get their turn in the order they came', TIMEOUT, async () => {
    const script = await isolate(ORDER);
    const runs = [script.run({ n: 0, ms: 1_500 })];
    for (let n = 1; n <= 12; n++) {
      await apart();
      runs.push(script.run({ n, ms: 20 }));
    }
    const answers = await Promise.all(runs);
    expect(answers.map((a) => a.status)).toEqual(answers.map(() => 'ok'));
    const last = await script.run({ n: 13 });
    expect(last.output).toEqual(Array.from({ length: 14 }, (_, n) => n));
  });
});
