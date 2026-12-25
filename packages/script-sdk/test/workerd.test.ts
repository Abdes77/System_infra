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
import { runtimeFiles } from '../src/runtime.ts';
import { type FakeApi, startFakeApi } from './fake-api.ts';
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
});
