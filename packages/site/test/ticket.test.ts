// @vitest-environment node
// The client of the public door (`src/client/ticket.ts`) as far as it needs no door: `fetch`, the
// clock and the wait are made up. The cases against the real door are in `browser.test.ts` among
// the door's own tests (packages/server/test/sites).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { doorClient } from '../src/client/ticket.ts';

const HOUR = 60 * 60 * 1000;
const PLACE = { versionId: 'version-1', pageKey: 'contact', sectionId: 'form' };
const words = () => new URLSearchParams({ message: 'Hello' });
const stored = () => Response.json({ stored: true });
const repeat = (ticket: string) =>
  Response.json({ ticket, repeat: true }, { status: 409, headers: { 'x-door': 'confirm' } });

/** `answers` are those to the sendings, in order; after them every sending is stored. */
function newClient(answers: (Response | (() => Response))[] = [], tickets = true) {
  const state = {
    clock: 0,
    asked: [] as string[],
    /** The fields of each sending. */
    sent: [] as Record<string, string>[],
    waits: [] as number[],
  };
  const client = doorClient({
    action: '/_s/form',
    door: 'sites.form',
    place: PLACE,
    fetch: (async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        state.sent.push(Object.fromEntries(init.body as URLSearchParams));
        const answer = answers.shift() ?? stored();
        return typeof answer === 'function' ? answer() : answer;
      }
      state.asked.push(url);
      return tickets
        ? Response.json({ ticket: `t${state.asked.length}` })
        : new Response(null, { status: 503 });
    }) as typeof fetch,
    now: () => state.clock,
    wait: async (ms) => {
      state.waits.push(ms);
      state.clock += ms;
    },
  });
  return Object.assign(state, { client });
}
const settled = () => new Promise((done) => setTimeout(done, 0));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the client of the door', () => {
  it('fetches one ticket for two touches, for the rule and the place', async () => {
    const page = newClient();
    page.client.touch();
    page.client.touch();
    await settled();
    page.client.touch();
    expect(page.asked).toEqual([
      '/_s/ticket?for=sites.form&version=version-1&page=contact&section=form',
    ]);
  });

  it('waits until its ticket is 2.1 s old and sends it with the words and the place', async () => {
    const page = newClient();
    page.client.touch();
    await settled();
    page.clock += 600;
    expect((await page.client.send(words())).state).toBe('answered');
    expect(page.waits).toEqual([1_500]);
    expect(page.sent).toEqual([
      {
        message: 'Hello',
        _ticket: 't1',
        _version: 'version-1',
        _page: 'contact',
        _section: 'form',
      },
    ]);
  });

  it('sends the ticket of a repeat at once', async () => {
    const page = newClient([repeat('again')]);
    expect((await page.client.send(words())).state).toBe('answered');
    expect(page.sent.map((fields) => fields._ticket)).toEqual(['t1', 'again']);
    // Only the first ticket had to grow old.
    expect(page.waits).toEqual([2_100]);
  });

  it('goes on by itself after one repeat only, and keeps the ticket of the second', async () => {
    const page = newClient([repeat('again'), repeat('third')]);
    expect(await page.client.send(words())).toEqual({ state: 'refused', code: 'confirm' });
    expect(page.sent).toHaveLength(2);
    await page.client.send(words());
    expect(page.sent.map((fields) => fields._ticket)).toEqual(['t1', 'again', 'third']);
    expect(page.asked).toHaveLength(1);
  });

  it('goes the ordinary way without a ticket', async () => {
    const page = newClient([], false);
    expect(await page.client.send(words())).toEqual({ state: 'plain' });
    expect(page.sent).toEqual([]);
  });

  it('goes the ordinary way without crypto.subtle, and asks nothing', async () => {
    const page = newClient();
    vi.stubGlobal('crypto', {});
    expect(await page.client.send(words())).toEqual({ state: 'plain' });
    expect(page.asked).toEqual([]);
    expect(page.sent).toEqual([]);
  });

  it('keeps the ticket over a try without an answer and a 429 of the route: one entry', async () => {
    // What an endpoint does that keeps one thing for one ticket; the first answer is lost.
    const entries = new Set<unknown>();
    const store = (fields: Record<string, string> | undefined) => entries.add(fields?._ticket);
    const page = newClient([
      () => {
        store(page.sent.at(-1));
        throw new TypeError('the line is gone');
      },
      new Response('429', { status: 429 }),
      () => {
        store(page.sent.at(-1));
        return stored();
      },
    ]);
    await expect(page.client.send(words())).rejects.toThrow('the line is gone');
    expect(await page.client.send(words())).toMatchObject({ response: { status: 429 } });
    expect(await page.client.send(words())).toMatchObject({ response: { status: 200 } });
    expect(page.sent.map((fields) => fields._ticket)).toEqual(['t1', 't1', 't1']);
    expect(page.asked).toHaveLength(1);
    expect(entries.size).toBe(1);
  });

  it.each([
    [200, 't2'],
    [400, 't2'],
    [403, 't2'],
    [404, 't2'],
    [422, 't2'],
    [428, 't2'],
    [429, 't1'],
    [430, 't2'],
    [499, 't2'],
    [500, 't1'],
    [503, 't1'],
  ])('after an answer %i of the endpoint the next one goes with %s', async (status, next) => {
    const page = newClient([new Response(null, { status })]);
    await page.client.send(words());
    await page.client.send(words());
    expect(page.sent.map((fields) => fields._ticket)).toEqual(['t1', next]);
  });

  it('keeps a ticket for 23 hours and not longer', async () => {
    const page = newClient();
    page.client.touch();
    await settled();
    page.clock += 23 * HOUR - 1;
    page.client.touch();
    expect(page.asked).toHaveLength(1);
    page.clock += 1;
    await page.client.send(words());
    expect(page.asked).toHaveLength(2);
    expect(page.sent.map((fields) => fields._ticket)).toEqual(['t2']);
  });
});
