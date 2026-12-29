// The script's part (`packages/site/src/client/ticket.ts`; Q45.1801 to Q45.1803) against the real
// `ticketAnswer`, `openDoor` and `doorRefusal`: `Page` is a browser on a page of the site and the
// endpoint behind it, which stores the words of a ticket once as `./index.ts` asks for.
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { type DoorAnswer, doorClient } from '../../../../site/src/client/ticket.ts';
import {
  askAgain,
  type DoorDeps,
  type DoorRule,
  doorRefusal,
  openDoor,
  ticketAnswer,
} from '../../../src/sites/door/index.ts';
import { env, lists, newPlace, newRule, newSite, newStand } from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const HOUR = 60 * 60 * 1000;
const above = () => newRule({ proofAfter: 0 });
const words = (message = 'Hello') => new URLSearchParams({ message, _more: '' });

/** One browser on one page. Its clock and the door's move together unless a test moves one. */
function newPage(rule: DoorRule = newRule(), over: { deps?: DoorDeps; ticketUrl?: string } = {}) {
  const site = newSite();
  const place = newPlace();
  const s = newStand();
  s.clock.at = Date.now();
  const deps: DoorDeps = { ...s.deps, ...over.deps };
  const page = {
    site,
    s,
    deps,
    /** What the client asked for, in order: `ticket`, or the answer to a sending. */
    log: [] as string[],
    waits: [] as number[],
    /** Ticket id to the digest of its words and whether they were suspect. */
    stored: new Map<string, { digest: string; message: string; suspect: boolean }>(),
    /** The next answers to be lost: `ticket` or `sending` after the door had them. */
    lose: [] as string[],
    /** In place of the endpoint's own answer. */
    answer: undefined as (() => Response) | undefined,
    headers: [] as Headers[],
    skew: 0,
  };
  const endpoint = async (request: Request): Promise<Response> => {
    const sent = await openDoor(request, site, rule, deps);
    if (!sent.ok) return doorRefusal(sent);
    const { command: id, digest } = sent.ticket;
    const before = page.stored.get(id);
    // Where the door uses the tickets up, what was noted is unique by the command alone.
    if (rule.usedBy === 'caller' && before && before.digest !== digest)
      return doorRefusal(askAgain(site, sent, deps));
    const message = sent.body.message?.join('|') ?? '';
    if (!before) page.stored.set(id, { digest, message, suspect: sent.suspect });
    return page.answer?.() ?? Response.json({ stored: id });
  };
  // As a browser's own `fetch`: not to be called as a method of something else.
  async function browserFetch(this: unknown, input: RequestInfo | URL, init: RequestInit = {}) {
    if (this !== undefined) throw new TypeError('Illegal invocation');
    const request = new Request(new URL(String(input), `https://${site.host}/contact`), init);
    if (request.method === 'POST') request.headers.set('origin', `https://${site.host}`);
    const what = request.method === 'POST' ? 'sending' : 'ticket';
    page.headers.push(request.headers);
    const response =
      what === 'ticket' ? ticketAnswer(request, site, deps) : await endpoint(request);
    const code = response.headers.get('x-door');
    if (page.lose[0] === what) {
      page.lose.shift();
      page.log.push(`${what} lost`);
      throw new TypeError('Failed to fetch');
    }
    page.log.push(what === 'ticket' ? what : (code ?? String(response.status)));
    return response;
  }
  const client = doorClient({
    action: '/_s/form',
    door: rule.name,
    place,
    fetch: browserFetch as typeof fetch,
    now: () => s.clock.at + page.skew,
    wait: async (ms) => {
      page.waits.push(ms);
      s.clock.at += ms;
    },
    ...(over.ticketUrl === undefined ? {} : { ticketUrl: over.ticketUrl }),
  });
  const kept = () => [...page.stored.values()].map(({ message, suspect }) => [message, suspect]);
  return Object.assign(page, { client, kept });
}
const settled = () => new Promise((done) => setTimeout(done, 20));
const response = (answer: DoorAnswer): Response => {
  if (answer.state !== 'answered') throw new Error(JSON.stringify(answer));
  return answer.response;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a sending', () => {
  it('goes out with the ticket fetched at the first touch, 2.1 s old, and is answered', async () => {
    const page = newPage();
    for (let i = 0; i < 5; i += 1) page.client.touch();
    await settled();
    page.client.touch();
    page.s.clock.at += 600;
    const answer = response(await page.client.send(words()));
    // The body is the caller's to read.
    expect(await answer.json()).toEqual({ stored: [...page.stored.keys()][0] });
    expect(page.log).toEqual(['ticket', '200']);
    expect(page.waits).toEqual([1_500]);
    expect(page.headers[1]?.get('accept')).toBe('application/json');
    expect(page.kept()).toEqual([['Hello', false]]);
    // The answer ended the ticket.
    await page.client.send(words());
    expect(page.log).toEqual(['ticket', '200', 'ticket', '200']);
    expect(page.stored.size).toBe(2);
  });

  it('without a touch fetches its ticket itself and waits', async () => {
    const page = newPage();
    page.client.touch();
    // The one on its way is the one it takes.
    response(await page.client.send(words()));
    expect(page.log).toEqual(['ticket', '200']);
    expect(page.waits).toEqual([2_100]);
  });

  it('waits at most 2.1 s when the clock of the browser is set back', async () => {
    const page = newPage();
    page.client.touch();
    await settled();
    page.skew = -5 * HOUR;
    response(await page.client.send(words()));
    expect(page.waits).toEqual([2_100]);
  });

  it('above the threshold solves the sum and is not suspect', async () => {
    const page = newPage(above());
    response(await page.client.send(words()));
    expect(page.log).toEqual(['ticket', 'proof_needed', '200']);
    expect(page.kept()).toEqual([['Hello', false]]);
  });

  it('of the same words twice at once is stored once', async () => {
    for (const age of [0, 25 * HOUR]) {
      const page = newPage(above());
      page.client.touch();
      await settled();
      // The door's clock only: the browser believes its ticket.
      page.s.clock.at += age;
      page.skew = -age;
      const both = await Promise.all([page.client.send(words()), page.client.send(words())]);
      for (const answer of both) expect(response(answer).status).toBe(200);
      expect(page.kept()).toEqual([['Hello', false]]);
    }
  });
});

describe('a ticket that does not hold', () => {
  it('above the threshold is replaced by a new one, solved and not suspect', async () => {
    const page = newPage(above());
    page.client.touch();
    await settled();
    page.s.clock.at += 25 * HOUR;
    page.skew = -25 * HOUR;
    response(await page.client.send(words()));
    expect(page.log).toEqual(['ticket', 'confirm', 'ticket', 'proof_needed', '200']);
    // Each ticket had its wait.
    expect(page.waits).toEqual([2_100, 2_100]);
    expect(page.kept()).toEqual([['Hello', false]]);
  });

  it('is replaced by the plain one of the answer when no other can be fetched', async () => {
    const page = newPage(above());
    page.client.touch();
    await settled();
    page.s.clock.at += 25 * HOUR;
    page.skew = -25 * HOUR;
    page.lose = ['ticket'];
    response(await page.client.send(words()));
    expect(page.log).toEqual(['ticket', 'confirm', 'ticket lost', '200']);
    expect(page.kept()).toEqual([['Hello', true]]);
  });

  it('is not sent at all after 23 hours', async () => {
    const page = newPage();
    page.client.touch();
    await settled();
    page.s.clock.at += 23 * HOUR;
    page.client.touch();
    await settled();
    response(await page.client.send(words()));
    expect(page.log).toEqual(['ticket', 'ticket', '200']);
  });

  it('asked about twice, the form goes the ordinary way', async () => {
    // Machines whose clocks disagree: the one that checks takes every ticket for a young one.
    const page = newPage();
    page.client.touch();
    await settled();
    let behind = 0;
    page.deps.now = () => {
      behind += HOUR;
      return page.s.clock.at - behind;
    };
    expect(await page.client.send(words())).toEqual({ state: 'plain' });
    expect(page.log.filter((what) => what === 'confirm').length).toBe(2);
    expect(page.stored.size).toBe(0);
  });
});

describe('after a network failure', () => {
  it('the same words go out with the same ticket and are stored once', async () => {
    for (const rule of [newRule(), above()]) {
      const page = newPage(rule);
      // Above the threshold the unproven sending is lost first, then the proven one.
      page.lose = ['sending'];
      await expect(page.client.send(words())).rejects.toThrow('Failed to fetch');
      page.client.touch();
      const answer = response(await page.client.send(words()));
      expect(page.log.filter((what) => what === 'ticket')).toHaveLength(1);
      expect(await answer.json()).toEqual({ stored: [...page.stored.keys()][0] });
      expect(page.kept()).toEqual([['Hello', false]]);
    }
  });

  it('other words get a ticket of their own, and both are stored', async () => {
    const page = newPage();
    page.lose = ['sending'];
    await expect(page.client.send(words('one'))).rejects.toThrow('Failed to fetch');
    response(await page.client.send(words('two')));
    expect(page.log).toEqual(['ticket', 'sending lost', 'ticket', '200']);
    expect(page.kept()).toEqual([
      ['one', false],
      ['two', false],
    ]);
  });

  it('a refusal in between does not cost the ticket: the words are stored once', async () => {
    const page = newPage(newRule({ addressTrust: 1, perAddress: { window: 600, max: 1 } }));
    page.lose = ['sending'];
    await expect(page.client.send(words())).rejects.toThrow('Failed to fetch');
    expect(await page.client.send(words())).toEqual({ state: 'refused', code: 'too_many' });
    page.s.clock.at += 601_000;
    response(await page.client.send(words()));
    expect(page.log.filter((what) => what === 'ticket')).toHaveLength(1);
    expect(page.kept()).toEqual([['Hello', false]]);
  });

  it('a 5xx leaves as much open: the caller gets it and the ticket stays', async () => {
    const page = newPage();
    page.answer = () => new Response('Bad gateway', { status: 502 });
    const first = response(await page.client.send(words()));
    expect([first.status, await first.text()]).toEqual([502, 'Bad gateway']);
    page.answer = undefined;
    response(await page.client.send(words()));
    expect(page.log).toEqual(['ticket', '502', '200']);
    expect(page.kept()).toEqual([['Hello', false]]);
  });
});

describe('at an endpoint whose tickets the door uses up', () => {
  const door = (over: Partial<DoorRule> = {}) =>
    newRule({ usedBy: 'door', addressTrust: 10, ...over });

  it('a repeat goes out by itself, at once, with the ticket of the answer', async () => {
    const page = newPage(door());
    page.lose = ['sending'];
    await expect(page.client.send(words())).rejects.toThrow('Failed to fetch');
    const answer = response(await page.client.send(words()));
    expect(page.log).toEqual(['ticket', 'sending lost', 'confirm', '200']);
    expect(page.waits).toEqual([2_100]);
    expect(await answer.json()).toEqual({ stored: [...page.stored.keys()][0] });
    expect(page.kept()).toEqual([['Hello', false]]);
    // The answer ended it: the same words again are a new sending.
    response(await page.client.send(words()));
    expect(page.log.slice(4)).toEqual(['ticket', '200']);
    expect(page.stored.size).toBe(2);
  });

  it('a double press is noted once and both are answered, also when a sum is asked', async () => {
    for (const rule of [door(), door({ proofAfter: 0 })]) {
      const page = newPage(rule);
      const both = await Promise.all([page.client.send(words()), page.client.send(words())]);
      for (const answer of both) expect(response(answer).status).toBe(200);
      expect(page.log.filter((what) => what === 'ticket')).toHaveLength(1);
      expect(page.log.filter((what) => what === 'confirm')).toHaveLength(1);
      expect(page.kept()).toEqual([['Hello', false]]);
    }
  });

  it('the sum of a repeat is solved again', async () => {
    const page = newPage(door({ proofAfter: 0 }));
    page.answer = () => new Response(null, { status: 503 });
    expect(response(await page.client.send(words())).status).toBe(503);
    page.answer = undefined;
    response(await page.client.send(words()));
    const again = ['proof_needed', 'confirm', 'proof_needed', '200'];
    expect(page.log).toEqual(['ticket', 'proof_needed', '503', ...again]);
    expect(page.kept()).toEqual([['Hello', false]]);
  });

  it('a second repeat is told, not sent the ordinary way; the next press goes through', async () => {
    const page = newPage(door());
    const { use } = page.deps;
    page.deps.use = async () => false;
    expect(await page.client.send(words())).toEqual({ state: 'refused', code: 'confirm' });
    expect(page.log).toEqual(['ticket', 'confirm', 'confirm']);
    page.deps.use = use;
    response(await page.client.send(words()));
    expect(page.log.slice(3)).toEqual(['200']);
    expect(page.kept()).toEqual([['Hello', false]]);
  });

  it('the answer to a repeat lost as well, the words are still noted once', async () => {
    const page = newPage(door());
    page.lose = ['sending'];
    await expect(page.client.send(words())).rejects.toThrow('Failed to fetch');
    page.answer = () => new Response(null, { status: 502 });
    expect(response(await page.client.send(words())).status).toBe(502);
    page.answer = undefined;
    response(await page.client.send(words()));
    expect(page.log.filter((what) => what === 'ticket')).toHaveLength(1);
    expect(page.kept()).toEqual([['Hello', false]]);
  });

  it('other words have a ticket of their own: after a lost one, after a repeat, or at once', async () => {
    const page = newPage(door());
    page.lose = ['sending'];
    await expect(page.client.send(words('one'))).rejects.toThrow('Failed to fetch');
    response(await page.client.send(words('two')));
    // Both wait for their 2 seconds at the same time, the second sent before the first is out.
    const both = ['three', 'four', 'five'].map((message) => page.client.send(words(message)));
    for (const answer of await Promise.all(both)) expect(response(answer).status).toBe(200);
    const kept = page.kept().map(([message]) => message);
    expect(kept.toSorted()).toEqual(['five', 'four', 'one', 'three', 'two']);
    expect(page.log.filter((what) => what === 'confirm')).toEqual([]);
  });

  it('a repeat of the first words leaves the ticket of other words sent meanwhile alone', async () => {
    const page = newPage(door());
    page.lose = ['sending'];
    await expect(page.client.send(words('one'))).rejects.toThrow('Failed to fetch');
    // `two` is pressed while `one` is out again, and is noted without its answer.
    const again = page.client.send(words('one'));
    page.answer = () => new Response(null, { status: 503 });
    const two = page.client.send(words('two'));
    for (const answer of await Promise.all([again, two])) expect(response(answer).status).toBe(503);
    page.answer = undefined;
    response(await page.client.send(words('two')));
    expect(page.kept().map(([message]) => message)).toEqual(['one', 'two']);
  });
});

describe('the ordinary way', () => {
  it('is for a browser that gets no ticket or has no crypto.subtle', async () => {
    const lost = newPage();
    lost.lose = ['ticket'];
    expect(await lost.client.send(words())).toEqual({ state: 'plain' });
    expect(lost.log).toEqual(['ticket lost']);
    const closed = newPage(newRule(), { deps: { env: {} as NodeJS.ProcessEnv } });
    expect(await closed.client.send(words())).toEqual({ state: 'plain' });
    expect(closed.log).toEqual(['ticket']);

    const old = newPage();
    vi.stubGlobal('crypto', {});
    expect(await old.client.send(words())).toEqual({ state: 'plain' });
    expect(old.log).toEqual([]);
  });

  it('is for a sum that cannot be solved', async () => {
    const page = newPage(above());
    page.client.touch();
    await settled();
    // Set after the door made its challenge: the browser's own derivation fails.
    const derive = vi.spyOn(crypto.subtle, 'deriveBits').mockRejectedValue(new Error('no'));
    try {
      expect(await page.client.send(words())).toEqual({ state: 'plain' });
    } finally {
      derive.mockRestore();
    }
    expect(page.log).toEqual(['ticket', 'proof_needed']);
    expect(page.stored.size).toBe(0);
  });
});

describe('a refusal', () => {
  it('is told by its code: the door closed after the ticket, the lane full', async () => {
    const page = newPage();
    page.client.touch();
    await settled();
    page.deps.env = {} as NodeJS.ProcessEnv;
    expect(await page.client.send(words())).toEqual({ state: 'refused', code: 'door_closed' });

    const full = newPage(newRule({ addressTrust: 1, perAddress: { window: 600, max: 1 } }));
    response(await full.client.send(words('one')));
    expect(await full.client.send(words('two'))).toEqual({ state: 'refused', code: 'too_many' });
    expect(full.log.filter((what) => what === 'proof_needed')).toHaveLength(1);
    expect(full.kept()).toEqual([['one', false]]);
  });

  it('of the endpoint itself is an answer, whatever words it uses', async () => {
    const page = newPage();
    page.answer = () => Response.json({ code: 'confirm', fields: ['email'] }, { status: 400 });
    const answer = response(await page.client.send(words()));
    expect(await answer.json()).toEqual({ code: 'confirm', fields: ['email'] });
    expect(page.log).toEqual(['ticket', '400']);
  });
});

describe('the answers of the door', () => {
  const site = newSite();
  const place = newPlace();
  const rule = newRule();
  const ask = (query: string, from = env) =>
    ticketAnswer(new Request(`https://internal.invalid/_s/ticket${query}`), site, {
      env: from,
      ...lists,
    });
  const seen = async (r: Response) => [r.status, r.headers.get('cache-control'), await r.json()];
  const good = `?for=${rule.name}&version=${place.versionId}&page=${place.pageKey}&section=${place.sectionId}`;

  it('to a ticket request: a ticket, a malformed place, a closed door; never kept', async () => {
    const got = await seen(ask(good));
    expect(got).toEqual([200, 'no-store', { ticket: expect.stringMatching(/^v2\./) }]);
    const noDoor = good.replace(/for=[^&]*&/, '');
    const bads = ['', '?version=x&page=a&section=b', `${good}&page=b`, `${good}%20`];
    // An endpoint has to be named, once, and be one there is.
    bads.push(noDoor, `${noDoor}&for=`, `${noDoor}&for=nobody`, `${good}&for=${rule.name}`);
    for (const bad of bads) {
      expect(await seen(ask(bad)), bad).toEqual([400, 'no-store', { code: 'bad_request' }]);
    }
    const closed = await seen(ask(good, {} as NodeJS.ProcessEnv));
    expect(closed).toEqual([403, 'no-store', { code: 'door_closed' }]);
  });

  it('to a refused sending: its status and code, a challenge or a ticket, no words', async () => {
    const challenge = { parameters: {} } as never;
    const body = { name: ['Åsa'] };
    const rows: [Parameters<typeof doorRefusal>[0], object][] = [
      [{ ok: false, status: 403, code: 'refused' }, { code: 'refused' }],
      [
        { ok: false, status: 429, code: 'proof_needed', challenge },
        { code: 'proof_needed', challenge },
      ],
      [
        { ok: false, status: 200, code: 'confirm', ticket: 't', repeat: true, place, body },
        { code: 'confirm', ticket: 't', repeat: true },
      ],
    ];
    for (const [result, value] of rows) {
      const answer = doorRefusal(result);
      expect(answer.headers.get('x-door')).toBe(result.code);
      expect(await seen(answer)).toEqual([result.status, 'no-store', value]);
    }
  });
});

describe('the file', () => {
  it('names the place of a ticket as the door does', async () => {
    // Compiled here: Vitest does not check types, and `pnpm typecheck` reads no test of this
    // package. Each type is assigned to the other, so a field that one of them lacks, or has of
    // another kind, is an error.
    const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
    const dir = await mkdtemp(join(tmpdir(), 'door-place-'));
    try {
      const door = path('../../../src/sites/door/ticket.ts');
      const client = path('../../../../site/src/client/ticket.ts');
      await writeFile(
        join(dir, 'place.ts'),
        `import type { TicketPlace as Client } from ${JSON.stringify(client)};
import type { TicketPlace as Door } from ${JSON.stringify(door)};
export const there = (place: Door): Client => place;
export const back = (place: Client): Door => place;
`,
      );
      const typeRoots = [path('../../../../../node_modules/@types')];
      const config = {
        extends: path('../../../../../tsconfig.base.json'),
        compilerOptions: { types: ['node'], typeRoots },
        files: ['place.ts'],
      };
      await writeFile(join(dir, 'tsconfig.json'), JSON.stringify(config));
      const tsc = spawnSync(path('../../../node_modules/.bin/tsc'), ['-p', dir], {
        encoding: 'utf8',
      });
      expect([tsc.stdout, tsc.status]).toEqual(['', 0]);
    } finally {
      await rm(dir, { recursive: true });
    }
  }, 60_000);

  it('is at most 3 kB gzip with what it imports, and takes nothing of the server', async () => {
    const file = new URL('../../../../site/src/client/ticket.ts', import.meta.url).pathname;
    // For the browser: an import of `node:` fails the build.
    const built = await build({
      entryPoints: [file],
      bundle: true,
      minify: true,
      format: 'esm',
      platform: 'browser',
      metafile: true,
      write: false,
    });
    const inputs = Object.keys(built.metafile.inputs).filter((f) => !f.includes('altcha-lib'));
    expect(inputs).toHaveLength(1);
    const size = gzipSync(built.outputFiles[0]?.contents ?? '').length;
    console.info(`door client: ${size} bytes gzip`);
    expect(size).toBeGreaterThan(500);
    expect(size).toBeLessThanOrEqual(3_000);
  });
});
