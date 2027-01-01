// @vitest-environment node
// Sending a file: started, put to its signed address, then sent with a message. What is counted here
// are the calls, for a file must never go out twice and never be said to be sent when nobody knows.
import { describe, expect, it, vi } from 'vitest';
import { checkFile } from '../src/files.ts';
import { FILE_TYPES, MAX_FILE_BYTES, type WidgetFile } from '../src/index.ts';
import type { WidgetResponse } from '../src/ports.ts';
import { createFakeWidgetServer, FILE_SAMPLES, sha256Hex } from '../src/testing/index.ts';
import { MESSAGES_PATH, SESSION_PATH, UPLOAD_TTL_MS } from '../src/wire.ts';
import {
  createWorld,
  HOUR,
  type Page,
  type PageOptions,
  readable,
  rejection,
  SECOND,
  type World,
} from './client-world.ts';

const MINUTE = 60 * SECOND;
const never = <T>() => new Promise<T>(() => {});
const lost = () => Promise.reject(new TypeError('Failed to fetch'));

function fileOf(name = 'a.txt', content = `the text of ${name}`) {
  const bytes = new TextEncoder().encode(content);
  return { name, type: 'text/plain', size: bytes.byteLength, bytes: vi.fn(async () => bytes) };
}

/** An answer the page can read. */
const reply = (status: number, headers: Record<string, string> = {}): WidgetResponse => ({
  status,
  headers: { get: (name) => headers[name] ?? null },
  json: async () => ({}),
});

/** Something that waits until the test lets it go on. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

type Step = 'session' | 'list' | 'start' | 'put' | 'post';
type Go = () => Promise<WidgetResponse>;

const stepOf = (kind: string, body: Record<string, unknown> | undefined): Step =>
  body && 'uploadStart' in body ? 'start' : (kind as Step);

/** Changes the calls of one step; the others go on as they are. */
function change(page: Page, step: Exclude<Step, 'put'>, how: (go: Go) => Promise<WidgetResponse>) {
  page.wire.via = (kind, go, body) => (stepOf(kind, body) === step ? how(go) : go());
}

function heal(page: Page) {
  page.wire.via = (_kind, go) => go();
  page.wire.put = (go) => go();
}

/** The steps of files and messages, without lists and session calls. */
const work = (page: Page) => page.steps.filter((s) => s !== 'list' && s !== 'session');

/** The list as a visitor reads it: the file, the text and the state. */
const shown = (page: Page) =>
  page.messages().map((m) => [m.file?.name ?? '', m.body, m.state].join('|'));

/** The bodies of the posts of one step. */
const bodies = (page: Page, step: 'start' | 'post') =>
  page
    .of('post')
    .map((c) => c.body as Record<string, unknown>)
    .filter((body) => stepOf('post', body) === step);

const fileIds = (page: Page) => bodies(page, 'post').map((body) => body.fileId);

async function opened(options: PageOptions = {}, w: World = createWorld()) {
  const page = w.page(options);
  await page.open();
  return { w, page };
}

/** Sends a file whose promise is rejected; what it was rejected with. */
async function failing(w: World, page: Page, file: WidgetFile = fileOf(), text?: string) {
  const failure = rejection(page.client.sendFile(file, text));
  await w.settle();
  return failure;
}

describe('a file on its way', () => {
  it('good: hashed, started, put and sent, each once and in this order', async () => {
    const { w, page } = await opened();
    const file = fileOf('photo of me.txt');
    const { messageId } = await page.client.sendFile(file, '  look at this ');
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post']);
    const { fileId } = w.server.uploads()[0] as { fileId: string };
    expect(bodies(page, 'start')).toEqual([
      {
        uploadStart: {
          name: 'photo of me.txt',
          size: file.size,
          type: 'text/plain',
          sha256: await sha256Hex(await file.bytes()),
        },
      },
    ]);
    expect(bodies(page, 'post')).toEqual([{ text: 'look at this', fileId }]);
    expect(w.server.messages()).toEqual([
      { id: messageId, author: 'customer', body: 'look at this', file: 'photo of me.txt' },
    ]);
    expect(w.server.uploads()).toEqual([
      { fileId, name: 'photo of me.txt', state: 'sent', stored: true },
    ]);
    // Once by the client, once by this test.
    expect(file.bytes).toHaveBeenCalledTimes(2);
  });

  it('good: the signed address gets exactly the headers of the answer, and the bytes', async () => {
    const seen: Request[] = [];
    const { page } = await opened({
      through: (handle) => async (request) => {
        if (request.method === 'PUT') seen.push(request.clone());
        return handle(request);
      },
    });
    const file = fileOf();
    await page.client.sendFile(file);
    const [put] = page.puts;
    const hash = (await sha256Hex(await file.bytes())).match(/../g) as string[];
    expect(put?.init.headers).toEqual({
      'content-type': 'text/plain',
      'if-none-match': '*',
      'x-amz-checksum-sha256': Buffer.from(hash.join(''), 'hex').toString('base64'),
    });
    expect(Object.keys(put?.init ?? {}).sort()).toEqual(['body', 'headers', 'signal']);
    expect(put?.init.body).toEqual(await file.bytes());
    expect(put?.url).toMatch(/^https:\/\/bucket\.files\.example\/t\//);
    expect(seen).toHaveLength(1);
    const token = page.token();
    expect(JSON.stringify([put?.url, [...(seen[0] as Request).headers]])).not.toContain(token);
    expect(seen[0]?.headers.has('authorization')).toBe(false);
    expect(seen[0]?.headers.has('cookie')).toBe(false);
  });

  it('good: an address without an origin, as the local store signs it, leads to the API', async () => {
    const w = createWorld({ store: 'local' });
    const { page } = await opened({}, w);
    await page.client.sendFile(fileOf());
    expect(page.puts[0]?.url).toMatch(
      new RegExp(`^${w.server.base}/api/files/local/upload/[0-9a-f-]+$`),
    );
    expect(page.puts[0]?.init.headers).toEqual({ 'content-type': 'text/plain' });
    expect(w.server.messages()).toHaveLength(1);
  });

  it('good: the message shows its file from the first moment, and once it is listed', async () => {
    const { w, page } = await opened();
    const file = fileOf();
    const sent = page.client.sendFile(file);
    expect(page.messages()).toEqual([
      {
        id: 'local:1',
        author: 'customer',
        body: '',
        at: '2026-12-22T12:00:00.000Z',
        state: 'sending',
        file: { name: 'a.txt', size: file.size },
      },
    ]);
    const { messageId } = await sent;
    expect(shown(page)).toEqual(['a.txt||sent']);
    await w.server.store(messageId);
    await w.advance(4 * SECOND);
    expect(page.messages()).toHaveLength(1);
    expect(page.messages()[0]).toMatchObject({
      id: messageId,
      state: 'sent',
      file: { name: 'a.txt', size: file.size },
    });
    // Also when the list is told anew.
    await page.client.send('next');
    expect(shown(page)).toEqual(['a.txt||sent', '|next|sent']);
    // The server tells nothing of files: another load of the page knows only the message.
    const { page: later } = await opened({ storage: page.storage }, w);
    expect(later.messages()[0]?.id).toBe(messageId);
    expect(later.messages()[0]).not.toHaveProperty('file');
  });

  it('good: a listener cannot change the file of a message', async () => {
    const { w, page } = await opened();
    page.client.onMessages((messages) => {
      try {
        for (const m of messages) if (m.file) m.file.name = 'evil.txt';
      } catch {
        // Frozen.
      }
    });
    await page.client.sendFile(fileOf());
    await w.settle();
    expect(shown(page)).toEqual(['a.txt||sent']);
  });

  it('good: a blank text beside a file is none, and a text of its own is checked', async () => {
    const { page } = await opened();
    await page.client.sendFile(fileOf(), ' \n ');
    expect(Object.keys(bodies(page, 'post')[0] ?? {})).toEqual(['fileId']);
    const before = page.calls.length;
    expect(await rejection(page.client.sendFile(fileOf(), 'x'.repeat(4001)))).toMatchObject({
      code: 'invalid_input',
      field: 'text',
    });
    expect(page.calls).toHaveLength(before);
    expect(page.messages()).toHaveLength(1);
  });

  it('good: a session that is due is renewed before the file starts', async () => {
    const { w, page } = await opened();
    w.sleep(13 * HOUR);
    page.steps.length = 0;
    await page.client.sendFile(fileOf());
    expect(page.steps.filter((s) => s !== 'list')).toEqual([
      'session',
      'hash',
      'start',
      'put',
      'post',
    ]);
  });
});

describe('beside the texts', () => {
  it('queue: a text sent during an upload arrives before the file', async () => {
    const { w, page } = await opened();
    const hold = gate();
    page.wire.put = async (go) => {
      await hold.opened;
      return go();
    };
    const file = page.client.sendFile(fileOf());
    await w.settle();
    expect(work(page)).toEqual(['hash', 'start', 'put']);
    await page.client.send('meanwhile');
    expect(w.server.messages().map((m) => m.body)).toEqual(['meanwhile']);
    hold.open();
    await file;
    expect(w.server.messages().map((m) => m.file ?? m.body)).toEqual(['meanwhile', 'a.txt']);
  });

  it('queue: the message with the file takes its place among the texts', async () => {
    const { w, page } = await opened();
    const hold = gate();
    const upload = gate();
    page.wire.put = async (go) => {
      await upload.opened;
      return go();
    };
    change(page, 'post', async (go) => {
      await hold.opened;
      return go();
    });
    const all = [page.client.sendFile(fileOf())];
    await w.settle();
    all.push(page.client.send('one'), page.client.send('two'));
    await w.settle();
    upload.open();
    await w.settle();
    all.push(page.client.send('three'));
    await w.settle();
    // One post at a time: only the first text is out.
    expect(bodies(page, 'post')).toEqual([{ text: 'one' }]);
    hold.open();
    await Promise.all(all);
    expect(w.server.messages().map((m) => m.file ?? m.body)).toEqual([
      'one',
      'two',
      'a.txt',
      'three',
    ]);
  });

  it('queue: two files go one after the other, the second unread until the first is sent', async () => {
    const { w, page } = await opened();
    const hold = gate();
    change(page, 'post', async (go) => {
      await hold.opened;
      return go();
    });
    const second = fileOf('b.txt');
    const sent = [page.client.sendFile(fileOf()), page.client.sendFile(second)];
    await w.settle();
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post']);
    expect(second.bytes).not.toHaveBeenCalled();
    hold.open();
    await Promise.all(sent);
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post', 'hash', 'start', 'put', 'post']);
    expect(w.server.messages().map((m) => m.file)).toEqual(['a.txt', 'b.txt']);
  });

  it('queue: a file that fails lets the next one go', async () => {
    const { w, page } = await opened();
    let first = true;
    page.wire.put = (go) => {
      if (!first) return go();
      first = false;
      return lost();
    };
    const failure = rejection(page.client.sendFile(fileOf()));
    await page.client.sendFile(fileOf('b.txt'));
    expect(await failure).toMatchObject({ code: 'unreachable', localId: 'local:1' });
    await w.settle();
    expect(shown(page)).toEqual(['a.txt||failed', 'b.txt||sent']);
  });
});

describe('a start that fails', () => {
  it('start: without an answer the file is failed, and a retry starts anew', async () => {
    const { w, page } = await opened();
    change(page, 'start', lost);
    expect(await failing(w, page)).toEqual({
      code: 'unreachable',
      field: undefined,
      retryAfterMs: undefined,
      localId: 'local:1',
      message: 'unreachable',
    });
    expect(shown(page)).toEqual(['a.txt||failed']);
    await w.advance(10 * MINUTE);
    expect(work(page)).toEqual(['hash', 'start']);
    heal(page);
    await page.client.retry('local:1');
    expect(work(page).slice(2)).toEqual(['hash', 'start', 'put', 'post']);
    expect(shown(page)).toEqual(['a.txt||sent']);
  });

  it('start: a refusal starts no recovery and is not tried again', async () => {
    const { w, page } = await opened();
    change(page, 'start', async () => reply(401));
    expect(await failing(w, page)).toMatchObject({ code: 'refused', localId: 'local:1' });
    expect(work(page)).toEqual(['hash', 'start']);
    await w.advance(20 * SECOND);
    expect(page.of('session')).toHaveLength(1);
    expect(work(page)).toEqual(['hash', 'start']);
    expect(page.status()).toBe('live');
  });

  it('start: over the limit it says when to try again', async () => {
    const { w, page } = await opened();
    change(page, 'start', async () => reply(429, { 'retry-after': '7' }));
    expect(await failing(w, page)).toMatchObject({ code: 'limited', retryAfterMs: 7000 });
    expect(work(page)).toEqual(['hash', 'start']);
  });

  it('start: it has 15 seconds, like every call', async () => {
    const { w, page } = await opened();
    change(page, 'start', () => never());
    const failure = rejection(page.client.sendFile(fileOf()));
    await w.advance(15 * SECOND - 1);
    expect(shown(page)).toEqual(['a.txt||sending']);
    await w.advance(1);
    expect(shown(page)).toEqual(['a.txt||failed']);
    expect(await failure).toMatchObject({ code: 'unreachable' });
  });
});

describe('a PUT that fails', () => {
  it.each([
    ['no answer', lost, 'unreachable'],
    ['a 500', async () => ({ status: 500 }), 'server'],
    ['a 403', async () => ({ status: 403 }), 'server'],
    ['a 304', async () => ({ status: 304 }), 'server'],
    // No earlier PUT can have stored the file.
    ['a first 412', async () => ({ status: 412 }), 'server'],
    ['a first 409', async () => ({ status: 409 }), 'server'],
  ])('put: %s is a failure, and no message goes out', async (_name, answer, code) => {
    const { w, page } = await opened();
    page.wire.put = answer;
    expect(await failing(w, page, fileOf(), 'with words')).toMatchObject({
      code,
      localId: 'local:1',
    });
    await w.advance(MINUTE);
    expect(work(page)).toEqual(['hash', 'start', 'put']);
    expect(shown(page)).toEqual(['a.txt|with words|failed']);
    expect(w.server.messages()).toEqual([]);
  });

  it('put: a retry before the end of the link uses the same link and the same fileId', async () => {
    const { w, page } = await opened();
    page.wire.put = lost;
    const file = fileOf();
    await failing(w, page, file);
    await w.advance(UPLOAD_TTL_MS - 1);
    heal(page);
    await page.client.retry('local:1');
    expect(work(page)).toEqual(['hash', 'start', 'put', 'put', 'post']);
    const [first, second] = page.puts;
    expect(second?.url).toBe(first?.url);
    expect(second?.init.headers).toEqual(first?.init.headers);
    expect(fileIds(page)).toEqual([w.server.uploads()[0]?.fileId]);
    expect(file.bytes).toHaveBeenCalledTimes(2);
  });

  it('put: a retry after the end of the link asks for a new one', async () => {
    const { w, page } = await opened();
    page.wire.put = lost;
    await failing(w, page);
    await w.advance(UPLOAD_TTL_MS);
    heal(page);
    await page.client.retry('local:1');
    expect(work(page)).toEqual(['hash', 'start', 'put', 'hash', 'start', 'put', 'post']);
    const [old, fresh] = w.server.uploads();
    expect(page.puts[1]?.url).not.toBe(page.puts[0]?.url);
    expect(fileIds(page)).toEqual([fresh?.fileId]);
    expect(old?.state).toBe('waiting');
  });

  it.each([
    ['ahead', 5 * HOUR],
    ['behind', -5 * HOUR],
  ])('put: the end of the link holds with a clock hours %s', async (_name, wrong) => {
    const w = createWorld();
    w.jump(wrong);
    const { page } = await opened({}, w);
    page.wire.put = lost;
    await failing(w, page);
    await w.advance(UPLOAD_TTL_MS - 1);
    await rejection(page.client.retry('local:1'));
    expect(work(page)).toEqual(['hash', 'start', 'put', 'put']);
    await w.advance(1);
    await rejection(page.client.retry('local:1'));
    expect(work(page).slice(4)).toEqual(['hash', 'start', 'put']);
  });

  it.each([
    ['bucket', 412],
    ['local', 409],
  ] as const)(
    'put: on a retry the %s answers %i, and the file counts as stored',
    async (store, status) => {
      const { w, page } = await opened({}, createWorld({ store }));
      // The bytes arrive, the answer does not.
      page.wire.put = async (go) => {
        await go();
        return lost();
      };
      await failing(w, page);
      expect(w.server.uploads()[0]).toMatchObject({ stored: true, state: 'waiting' });
      const answers: number[] = [];
      page.wire.put = async (go) => {
        const answer = await go();
        answers.push(answer.status);
        return answer;
      };
      await page.client.retry('local:1');
      expect(answers).toEqual([status]);
      expect(work(page)).toEqual(['hash', 'start', 'put', 'put', 'post']);
      expect(w.server.messages()).toHaveLength(1);
    },
  );

  it.each([403, 500])('put: on a retry %i is still a failure', async (status) => {
    const { w, page } = await opened();
    page.wire.put = lost;
    await failing(w, page);
    page.wire.put = async () => ({ status });
    expect(await rejection(page.client.retry('local:1'))).toMatchObject({ code: 'server' });
    expect(work(page)).toEqual(['hash', 'start', 'put', 'put']);
  });

  it('put: a 412 for the first PUT of a new link is a failure again', async () => {
    const { w, page } = await opened();
    page.wire.put = lost;
    await failing(w, page);
    await w.advance(UPLOAD_TTL_MS);
    page.wire.put = async () => ({ status: 412 });
    expect(await rejection(page.client.retry('local:1'))).toMatchObject({ code: 'server' });
    expect(work(page)).toEqual(['hash', 'start', 'put', 'hash', 'start', 'put']);
  });

  it('put: it has two minutes, then it is stopped', async () => {
    const { w, page } = await opened();
    page.wire.put = () => never();
    const failure = rejection(page.client.sendFile(fileOf()));
    await w.settle();
    await w.advance(2 * MINUTE - 1);
    expect(shown(page)).toEqual(['a.txt||sending']);
    expect(page.puts[0]?.init.signal.aborted).toBe(false);
    await w.advance(1);
    expect(await failure).toMatchObject({ code: 'unreachable', localId: 'local:1' });
    expect(page.puts[0]?.init.signal.aborted).toBe(true);
    expect(shown(page)).toEqual(['a.txt||failed']);
    // Late bytes change nothing: the retry finds them.
    heal(page);
    await page.client.retry('local:1');
    expect(work(page)).toEqual(['hash', 'start', 'put', 'put', 'post']);
  });

  it.each([201, 204])('put: %i is a success too', async (status) => {
    const { page } = await opened();
    page.wire.put = async (go) => {
      await go();
      return { status };
    };
    await page.client.sendFile(fileOf());
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post']);
  });

  it('put: one that takes nearly two minutes is good', async () => {
    const { w, page } = await opened();
    const hold = gate();
    page.wire.put = async (go) => {
      await hold.opened;
      return go();
    };
    const sent = page.client.sendFile(fileOf());
    await w.advance(2 * MINUTE - 1);
    hold.open();
    await sent;
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post']);
  });
});

describe('a message that is refused', () => {
  /** The next posts of a message answer 401, readably; the server never sees them. */
  function refuse(page: Page, times: number) {
    let left = times;
    change(page, 'post', (go) => (left-- > 0 ? Promise.resolve(reply(401)) : go()));
  }

  it('message: refused once, the retry sends it alone', async () => {
    const { w, page } = await opened();
    refuse(page, 1);
    const file = fileOf();
    expect(await failing(w, page, file, 'words')).toMatchObject({
      code: 'refused',
      localId: 'local:1',
    });
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post']);
    expect(shown(page)).toEqual(['a.txt|words|failed']);
    // Also after the link has ended: the bytes are there.
    await w.advance(UPLOAD_TTL_MS + MINUTE);
    expect(page.of('session')).toHaveLength(1);
    await page.client.retry('local:1');
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post', 'post']);
    const [first, second] = bodies(page, 'post');
    expect(second).toEqual(first);
    expect(file.bytes).toHaveBeenCalledTimes(1);
  });

  it('message: refused twice, the next retry is a new upload', async () => {
    const { w, page } = await opened();
    refuse(page, 2);
    await failing(w, page);
    expect(await rejection(page.client.retry('local:1'))).toMatchObject({ code: 'refused' });
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post', 'post']);
    await page.client.retry('local:1');
    expect(work(page).slice(5)).toEqual(['hash', 'start', 'put', 'post']);
    const [a, b, c] = fileIds(page);
    expect(b).toBe(a);
    expect(c).not.toBe(a);
    expect(page.of('session')).toHaveLength(1);
  });

  it('message: a content check that failed needs a new upload, which a second retry makes', async () => {
    const { w, page } = await opened({ through: readable });
    w.server.failNextContent();
    await failing(w, page);
    await rejection(page.client.retry('local:1'));
    await page.client.retry('local:1');
    expect(work(page)).toEqual([
      'hash',
      'start',
      'put',
      'post',
      'post',
      'hash',
      'start',
      'put',
      'post',
    ]);
    expect(w.server.uploads().map((u) => u.state)).toEqual(['failed', 'sent']);
    expect(w.server.messages()).toHaveLength(1);
  });

  it('message: over the limit is no refusal, and the file is kept', async () => {
    const { w, page } = await opened();
    change(page, 'post', async () => reply(429, { 'retry-after': '3' }));
    expect(await failing(w, page)).toMatchObject({ code: 'limited', retryAfterMs: 3000 });
    refuse(page, 1);
    await rejection(page.client.retry('local:1'));
    change(page, 'post', async () => reply(429, { 'retry-after': '3' }));
    expect(await rejection(page.client.retry('local:1'))).toMatchObject({ code: 'limited' });
    heal(page);
    await page.client.retry('local:1');
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post', 'post', 'post', 'post']);
    expect(new Set(fileIds(page)).size).toBe(1);
  });

  it('message: in a new session the retry is a new upload', async () => {
    const { w, page } = await opened();
    refuse(page, 1);
    await failing(w, page);
    w.server.revoke(page.token());
    await w.advance(MINUTE);
    expect(page.of('session')).toHaveLength(2);
    page.steps.length = 0;
    await page.client.retry('local:1');
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post']);
    const [a, b] = fileIds(page);
    expect(b).not.toBe(a);
  });
});

describe('a message without an answer', () => {
  it('unknown: it is never sent again and never matched, and only discard ends it', async () => {
    const { w, page } = await opened();
    w.server.loseNextPostAnswer();
    expect(await failing(w, page)).toMatchObject({ code: 'unreachable', localId: 'local:1' });
    await w.advance(5 * MINUTE);
    // The server has it and lists an empty message, which proves nothing.
    expect(w.server.messages()).toHaveLength(1);
    expect(shown(page)).toEqual(['||sent', 'a.txt||unknown']);
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post']);
    const calls = page.calls.length;
    expect(await rejection(page.client.retry('local:1'))).toMatchObject({ code: 'invalid_input' });
    page.client.cancelFile('local:1');
    expect(page.calls).toHaveLength(calls);
    expect(shown(page)).toEqual(['||sent', 'a.txt||unknown']);
    page.client.discard('local:1');
    expect(shown(page)).toEqual(['||sent']);
  });

  it('unknown: neither is a file with a text, though the list has that text', async () => {
    const { w, page } = await opened();
    w.server.loseNextPostAnswer();
    await failing(w, page, fileOf(), 'see this');
    await w.advance(MINUTE);
    expect(shown(page)).toEqual(['|see this|sent', 'a.txt|see this|unknown']);
  });

  it('unknown: with a lost answer of both a text and a file only the text is matched', async () => {
    const { w, page } = await opened();
    w.server.loseNextPostAnswer();
    await failing(w, page, fileOf(), 'the same');
    w.server.loseNextPostAnswer();
    const text = rejection(page.client.send('the same'));
    await w.settle();
    expect(await text).toMatchObject({ code: 'unreachable' });
    await w.advance(MINUTE);
    expect(shown(page)).toEqual(['|the same|sent', '|the same|sent', 'a.txt|the same|unknown']);
  });

  it('unknown: a broken answer is one too', async () => {
    const { w, page } = await opened();
    change(page, 'post', async () => reply(502));
    expect(await failing(w, page)).toMatchObject({ code: 'server' });
    expect(shown(page)).toEqual(['a.txt||unknown']);
    await w.advance(MINUTE);
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post']);
  });

  it('unknown: it takes no place, for the server let go of it', async () => {
    const { w, page } = await opened();
    for (let i = 0; i < 3; i++) {
      w.server.loseNextPostAnswer();
      await failing(w, page, fileOf(`${i}.txt`));
    }
    await page.client.sendFile(fileOf());
    expect(w.server.messages()).toHaveLength(4);
  });
});

describe('unfinished files', () => {
  /** Files that were started and whose bytes never arrived. */
  async function unfinished(w: World, page: Page, count: number) {
    page.wire.put = lost;
    for (let i = 0; i < count; i++) await failing(w, page, fileOf(`${i}.txt`));
    heal(page);
  }

  it('places: the third goes, a fourth is refused without a call and unread', async () => {
    const { w, page } = await opened();
    await unfinished(w, page, 2);
    page.wire.put = lost;
    expect(await failing(w, page)).toMatchObject({ code: 'unreachable' });
    heal(page);
    const calls = page.calls.length;
    const fourth = fileOf('fourth.txt');
    expect(await failing(w, page, fourth)).toEqual({
      code: 'too_many_files',
      field: undefined,
      retryAfterMs: undefined,
      localId: 'local:4',
      message: 'too_many_files',
    });
    expect(page.calls).toHaveLength(calls);
    expect(fourth.bytes).not.toHaveBeenCalled();
    expect(shown(page).at(-1)).toBe('fourth.txt||failed');
    // A place is free again as soon as one of them is sent.
    await page.client.retry('local:1');
    await page.client.retry('local:4');
    expect(w.server.messages().map((m) => m.file)).toEqual(['0.txt', 'fourth.txt']);
  });

  it('places: a discarded file keeps its place, and so does a link that ended', async () => {
    const { w, page } = await opened();
    await unfinished(w, page, 3);
    page.client.discard('local:1');
    await w.advance(UPLOAD_TTL_MS + MINUTE);
    const calls = work(page).length;
    expect(await failing(w, page)).toMatchObject({ code: 'too_many_files' });
    // Its new link would take a fourth place.
    expect(await rejection(page.client.retry('local:2'))).toMatchObject({
      code: 'too_many_files',
      localId: 'local:2',
    });
    expect(work(page)).toHaveLength(calls);
  });

  it('places: a message that is refused twice frees its place', async () => {
    const { w, page } = await opened({ through: readable });
    await unfinished(w, page, 2);
    w.server.failNextContent();
    await failing(w, page);
    expect(await failing(w, page, fileOf('b.txt'))).toMatchObject({ code: 'too_many_files' });
    await rejection(page.client.retry('local:3'));
    await page.client.retry('local:3');
    expect(w.server.messages()).toHaveLength(1);
  });

  it('places: a message that a stop interrupted takes none', async () => {
    const { w, page } = await opened();
    for (let i = 0; i < 3; i++) {
      change(page, 'post', async (go) => {
        await go();
        return never();
      });
      const failure = failing(w, page, fileOf(`${i}.txt`));
      await w.settle();
      page.client.stop();
      await failure;
      heal(page);
      await page.open();
    }
    expect(shown(page).filter((line) => line.endsWith('unknown'))).toHaveLength(3);
    await page.client.sendFile(fileOf());
    expect(w.server.messages()).toHaveLength(4);
  });

  it('places: a start without an answer or refused takes none here', async () => {
    const { w, page } = await opened();
    change(page, 'start', async () => reply(401));
    for (let i = 0; i < 4; i++) await failing(w, page);
    heal(page);
    await page.client.sendFile(fileOf());
    expect(w.server.messages()).toHaveLength(1);
  });

  it('places: a new session counts from zero', async () => {
    const { w, page } = await opened();
    await unfinished(w, page, 3);
    w.server.revoke(page.token());
    await w.advance(MINUTE);
    expect(page.of('session')).toHaveLength(2);
    await unfinished(w, page, 3);
    expect(await failing(w, page)).toMatchObject({ code: 'too_many_files' });
    expect(w.server.uploads()).toHaveLength(6);
  });

  it('places: a session that goes on after a stop keeps them', async () => {
    const { w, page } = await opened();
    await unfinished(w, page, 3);
    page.client.stop();
    await page.open();
    expect(await failing(w, page)).toMatchObject({ code: 'too_many_files' });
    await page.client.retry('local:1');
    expect(fileIds(page)).toEqual([w.server.uploads()[0]?.fileId]);
  });
});

describe('a file given up', () => {
  const gaveUp = { code: 'stopped', localId: 'local:1' };

  it('cancel: while it waits behind another file, nothing of it was called', async () => {
    const { w, page } = await opened();
    const hold = gate();
    page.wire.put = async (go) => {
      await hold.opened;
      return go();
    };
    const first = page.client.sendFile(fileOf());
    const second = fileOf('b.txt');
    const failure = rejection(page.client.sendFile(second));
    await w.settle();
    page.client.cancelFile('local:2');
    expect(await failure).toMatchObject({ code: 'stopped', localId: 'local:2' });
    hold.open();
    await first;
    await w.settle();
    expect(second.bytes).not.toHaveBeenCalled();
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post']);
    expect(shown(page)).toEqual(['b.txt||failed', 'a.txt||sent'].sort());
  });

  it('cancel: during the start no byte goes out, and the retry uses that start', async () => {
    const { w, page } = await opened();
    const hold = gate();
    change(page, 'start', async (go) => {
      await hold.opened;
      return go();
    });
    const failure = rejection(page.client.sendFile(fileOf()));
    await w.settle();
    page.client.cancelFile('local:1');
    expect(await failure).toMatchObject(gaveUp);
    expect(shown(page)).toEqual(['a.txt||failed']);
    hold.open();
    await w.settle();
    expect(work(page)).toEqual(['hash', 'start']);
    // No byte went to the address: a 412 cannot come from an earlier PUT of this file.
    page.wire.put = async () => ({ status: 412 });
    expect(await rejection(page.client.retry('local:1'))).toMatchObject({ code: 'server' });
    heal(page);
    await page.client.retry('local:1');
    expect(work(page)).toEqual(['hash', 'start', 'put', 'put', 'post']);
    expect(w.server.uploads()).toHaveLength(1);
  });

  it('cancel: a start given up still counts its place', async () => {
    const { w, page } = await opened();
    for (let i = 1; i <= 3; i++) {
      const hold = gate();
      change(page, 'start', async (go) => {
        await hold.opened;
        return go();
      });
      const failure = rejection(page.client.sendFile(fileOf()));
      await w.settle();
      page.client.cancelFile(`local:${i}`);
      await failure;
      hold.open();
      await w.settle();
    }
    heal(page);
    expect(await failing(w, page)).toMatchObject({ code: 'too_many_files' });
    expect(w.server.uploads()).toHaveLength(3);
  });

  it('cancel: a retry during the start that was given up waits for its answer', async () => {
    const { w, page } = await opened();
    const hold = gate();
    change(page, 'start', async (go) => {
      await hold.opened;
      return go();
    });
    const failure = rejection(page.client.sendFile(fileOf()));
    await w.settle();
    page.client.cancelFile('local:1');
    await failure;
    const again = page.client.retry('local:1');
    await w.settle();
    expect(work(page)).toEqual(['hash', 'start']);
    hold.open();
    await again;
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post']);
  });

  it('cancel: during the PUT it is stopped, and the next file goes', async () => {
    const { w, page } = await opened();
    page.wire.put = () => never();
    const failure = rejection(page.client.sendFile(fileOf()));
    await w.settle();
    page.client.cancelFile('local:1');
    expect(await failure).toMatchObject(gaveUp);
    await w.settle();
    expect(page.puts[0]?.init.signal.aborted).toBe(true);
    expect(shown(page)).toEqual(['a.txt||failed']);
    heal(page);
    await page.client.sendFile(fileOf('b.txt'));
    expect(w.server.messages().map((m) => m.file)).toEqual(['b.txt']);
    await page.client.retry('local:1');
    expect(w.server.messages().map((m) => m.file)).toEqual(['b.txt', 'a.txt']);
    expect(w.server.uploads()).toHaveLength(2);
  });

  it('cancel: while its message waits behind a text, it is not sent', async () => {
    const { w, page } = await opened();
    const hold = gate();
    const upload = gate();
    page.wire.put = async (go) => {
      await upload.opened;
      return go();
    };
    change(page, 'post', async (go) => {
      await hold.opened;
      return go();
    });
    const failure = rejection(page.client.sendFile(fileOf()));
    await w.settle();
    const text = page.client.send('first');
    upload.open();
    await w.settle();
    page.client.cancelFile('local:1');
    expect(await failure).toMatchObject(gaveUp);
    hold.open();
    await text;
    await w.settle();
    expect(w.server.messages().map((m) => m.body)).toEqual(['first']);
    // The bytes are there: the retry sends the message alone.
    await page.client.retry('local:1');
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post', 'post']);
  });

  it('cancel: once its message is under way it is too late', async () => {
    const { w, page } = await opened();
    const hold = gate();
    change(page, 'post', async (go) => {
      await hold.opened;
      return go();
    });
    const sent = page.client.sendFile(fileOf());
    await w.settle();
    page.client.cancelFile('local:1');
    await w.settle();
    expect(shown(page)).toEqual(['a.txt||sending']);
    hold.open();
    await sent;
    expect(shown(page)).toEqual(['a.txt||sent']);
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post']);
  });

  it('cancel: while its bytes are read nothing is called', async () => {
    const { w, page } = await opened();
    const file = { ...fileOf(), bytes: vi.fn(() => never<Uint8Array>()) };
    const failure = rejection(page.client.sendFile(file));
    await w.settle();
    page.client.cancelFile('local:1');
    expect(await failure).toMatchObject(gaveUp);
    await page.client.sendFile(fileOf('b.txt'));
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post']);
  });

  it('cancel: a text, another id, or a client that is not started change nothing', async () => {
    const { w, page } = await opened();
    change(page, 'post', () => never());
    const text = rejection(page.client.send('a text'));
    await w.settle();
    page.client.cancelFile('local:1');
    page.client.cancelFile('local:9');
    await w.settle();
    expect(shown(page)).toEqual(['|a text|sending']);
    page.client.stop();
    expect(await text).toMatchObject({ code: 'stopped' });
    page.client.cancelFile('local:1');
    expect(shown(page)).toEqual(['|a text|failed']);
  });

  it.each([
    ['start', ['hash', 'start'], 'failed'],
    ['put', ['hash', 'start', 'put'], 'failed'],
    ['post', ['hash', 'start', 'put', 'post'], 'unknown'],
  ] as const)('stop: during the %s it ends everything', async (step, steps, state) => {
    const { w, page } = await opened();
    const hold = gate();
    if (step === 'put') {
      page.wire.put = async (go) => {
        await hold.opened;
        return go();
      };
    } else {
      change(page, step, async (go) => {
        await hold.opened;
        return go();
      });
    }
    const failures = [
      rejection(page.client.sendFile(fileOf())),
      rejection(page.client.sendFile(fileOf('b.txt'))),
    ];
    await w.settle();
    page.client.stop();
    expect(await Promise.all(failures)).toMatchObject([gaveUp, { code: 'stopped' }]);
    expect(shown(page)).toEqual([`a.txt||${state}`, 'b.txt||failed']);
    if (step === 'put') expect(page.puts[0]?.init.signal.aborted).toBe(true);
    hold.open();
    await w.advance(MINUTE);
    expect(work(page)).toEqual(steps);
    expect(w.timers.size).toBe(0);
    expect(shown(page)).toEqual([`a.txt||${state}`, 'b.txt||failed']);
  });

  it('stop: a file under way is not sent by the next start; its retry sends it', async () => {
    const { w, page } = await opened();
    page.wire.put = () => never();
    const failure = rejection(page.client.sendFile(fileOf()));
    await w.settle();
    page.client.stop();
    await failure;
    heal(page);
    await page.open();
    await w.advance(MINUTE);
    expect(work(page)).toEqual(['hash', 'start', 'put']);
    await page.client.retry('local:1');
    expect(work(page)).toEqual(['hash', 'start', 'put', 'put', 'post']);
  });
});

describe('a session that ends or waits', () => {
  it.each(['start', 'put'] as const)(
    'session: a new one during the %s fails the file',
    async (step) => {
      const { w, page } = await opened();
      const hold = gate();
      if (step === 'put') {
        page.wire.put = async (go) => {
          await hold.opened;
          return go();
        };
      } else {
        change(page, 'start', async (go) => {
          const answer = await go();
          await hold.opened;
          return answer;
        });
      }
      const failure = rejection(page.client.sendFile(fileOf()));
      await w.settle();
      w.server.revoke(page.token());
      await w.advance(14 * SECOND);
      expect(page.of('session')).toHaveLength(2);
      hold.open();
      expect(await failure).toMatchObject({ code: 'expired', localId: 'local:1' });
      await w.advance(MINUTE);
      expect(work(page)).toEqual(step === 'put' ? ['hash', 'start', 'put'] : ['hash', 'start']);
      expect(shown(page)).toEqual(['a.txt||failed']);
      // Its retry is a new upload of the new session.
      heal(page);
      page.steps.length = 0;
      await page.client.retry('local:1');
      expect(work(page)).toEqual(['hash', 'start', 'put', 'post']);
      const posts = page.of('post');
      expect(posts.at(-1)?.token).toBe(page.token());
      expect(posts.at(-1)?.token).not.toBe(posts[0]?.token);
      expect(w.server.messages()).toHaveLength(1);
    },
  );

  it('session: a message that waited behind a text when it changed does not go out', async () => {
    const { w, page } = await opened({ through: readable });
    const upload = gate();
    page.wire.put = async (go) => {
      await upload.opened;
      return go();
    };
    const failure = rejection(page.client.sendFile(fileOf()));
    await w.settle();
    w.server.revoke(page.token());
    // Its refusal finds the end of the session; the file is brought up meanwhile.
    const text = page.client.send('hello');
    upload.open();
    await text;
    expect(await failure).toMatchObject({ code: 'expired' });
    expect(fileIds(page).filter((id) => id !== undefined)).toEqual([]);
    expect(w.server.messages().map((m) => m.body)).toEqual(['hello']);
  });

  it('session: during a recovery a file waits, and then goes with the new token', async () => {
    const { w, page } = await opened();
    const hold = gate();
    change(page, 'session', async (go) => {
      await hold.opened;
      return go();
    });
    w.server.revoke(page.token());
    await w.advance(9 * SECOND);
    expect(page.of('session')).toHaveLength(2);
    const file = fileOf();
    const sent = page.client.sendFile(file);
    await w.settle();
    expect(work(page)).toEqual([]);
    expect(file.bytes).not.toHaveBeenCalled();
    hold.open();
    await sent;
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post']);
    expect(page.of('post')[0]?.token).toBe(page.token());
  });

  it('session: a new one while the file is read is the one it goes to', async () => {
    const { w, page } = await opened();
    const renewed = gate();
    change(page, 'session', async (go) => {
      await renewed.opened;
      return go();
    });
    const read = gate();
    const file = fileOf();
    const bytes = async () => {
      await read.opened;
      return file.bytes();
    };
    const sent = page.client.sendFile({ ...file, bytes });
    await w.settle();
    w.server.revoke(page.token());
    await w.advance(9 * SECOND);
    expect(page.of('session')).toHaveLength(2);
    read.open();
    await w.settle();
    // Hashed, and waiting: the start needs the session.
    expect(work(page)).toEqual(['hash']);
    renewed.open();
    await sent;
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post']);
    expect(page.of('post').map((c) => c.token)).toEqual([page.token(), page.token()]);
  });

  it('session: a file ends the long wait for the next session check, like a text', async () => {
    const { w, page } = await opened();
    w.server.setOffline(true);
    await w.advance(2 * MINUTE);
    expect(page.status()).toBe('reconnecting');
    w.server.setOffline(false);
    const checks = page.of('session').length;
    const began = w.seconds();
    const sent = page.client.sendFile(fileOf());
    await w.advance(3 * SECOND);
    await sent;
    expect(page.of('session')).toHaveLength(checks + 1);
    expect((page.of('session').at(-1)?.at as number) - began).toBeLessThanOrEqual(3);
    expect(w.server.messages()).toHaveLength(1);
  });

  it('session: in the state profile a file waits for the name', async () => {
    const w = createWorld();
    const page = w.page({ nameRequired: true });
    await page.open();
    expect(page.status()).toBe('profile');
    const sent = page.client.sendFile(fileOf());
    await w.advance(MINUTE);
    expect(work(page)).toEqual([]);
    expect(shown(page)).toEqual(['a.txt||sending']);
    await page.client.start({ name: 'Visitor' });
    await sent;
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post']);
  });

  it('session: in the state profile a file can be given up', async () => {
    const w = createWorld();
    const page = w.page({ nameRequired: true });
    await page.open();
    const failure = rejection(page.client.sendFile(fileOf()));
    await w.settle();
    page.client.cancelFile('local:1');
    expect(await failure).toMatchObject({ code: 'stopped' });
    await page.client.start({ name: 'Visitor' });
    await w.advance(MINUTE);
    expect(work(page)).toEqual([]);
  });
});

describe('what may be sent', () => {
  const show = (s: { name: string; type: string; size: number }) =>
    `${JSON.stringify(s.name).slice(0, 30)} ${s.type} ${s.size}`;
  const problemOf = (file: { name: string; type: string; size: number }) => {
    try {
      checkFile(file);
      return undefined;
    } catch (error) {
      const { code, field, problem } = error as Record<string, unknown>;
      expect([code, field]).toEqual(['invalid_input', 'file']);
      return problem;
    }
  };

  it('samples: the list has every type with each extension, and both sides of each bound', () => {
    const pairs = Object.entries(FILE_TYPES).flatMap(([type, extensions]) =>
      extensions.map((extension) => `${extension} ${type}`),
    );
    const good = FILE_SAMPLES.filter((s) => s.problem === undefined).map(
      (s) => `${s.name.split('.').at(-1)} ${s.type}`,
    );
    expect(pairs.filter((pair) => !good.includes(pair))).toEqual([]);
    const lengths = FILE_SAMPLES.map((s) => [...s.name].length);
    expect(lengths).toEqual(expect.arrayContaining([0, 1024, 1025]));
    const sizes = FILE_SAMPLES.map((s) => s.size);
    expect(sizes).toEqual(expect.arrayContaining([0, 1, MAX_FILE_BYTES, MAX_FILE_BYTES + 1]));
    expect(MAX_FILE_BYTES).toBe(26_214_400);
  });

  it.each(FILE_SAMPLES.map((s) => ({ ...s, shown: show(s) })))(
    'samples: $shown is judged by the client: $problem',
    ({ name, type, size, problem }) => {
      expect(problemOf({ name, type, size })).toBe(problem);
    },
  );

  it('samples: the fake judges each like the client', async () => {
    for (const { name, type, size, problem } of FILE_SAMPLES) {
      const fake = createFakeWidgetServer();
      const post = (path: string, body: unknown, token?: string) =>
        fake.handle(
          new Request(`${fake.base}${path}`, {
            method: 'POST',
            headers: {
              origin: fake.site,
              'content-type': 'application/json',
              ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
            },
            body: JSON.stringify(body),
          }),
        );
      const session = await post(SESSION_PATH, { key: fake.key });
      const { token } = (await session.json()) as { token: string };
      const uploadStart = { name, type, size, sha256: 'a'.repeat(64) };
      const answer = await post(MESSAGES_PATH, { uploadStart }, token);
      expect(answer.status, show({ name, type, size })).toBe(problem === undefined ? 200 : 401);
    }
  });

  it.each(
    Object.entries(FILE_TYPES).flatMap(([type, extensions]) => extensions.map((e) => [e, type])),
  )('type: left empty, the one of .%s is %s', async (extension, type) => {
    const { page } = await opened();
    await page.client.sendFile({ ...fileOf(`a.${extension?.toUpperCase()}`), type: '' });
    expect(bodies(page, 'start')).toMatchObject([{ uploadStart: { type } }]);
  });

  it('type: left empty with another extension it is refused', () => {
    expect(problemOf({ name: 'a.exe', type: '', size: 1 })).toBe('type');
    expect(problemOf({ name: 'a', type: '', size: 1 })).toBe('type');
  });

  it('refused: a file that cannot be taken is neither called for, read nor listed', async () => {
    const { page } = await opened();
    const calls = page.calls.length;
    const file = { ...fileOf('a.exe'), type: 'application/x-msdownload' };
    expect(await rejection(page.client.sendFile(file))).toEqual({
      code: 'invalid_input',
      field: 'file',
      problem: 'type',
      retryAfterMs: undefined,
      localId: undefined,
      message: 'invalid_input',
    });
    expect(page.calls).toHaveLength(calls);
    expect(file.bytes).not.toHaveBeenCalled();
    expect(page.messages()).toEqual([]);
  });

  it('refused: a page that cannot send files calls nothing', async () => {
    const { w, page } = await opened({ noUpload: true });
    const calls = page.calls.length;
    const file = fileOf();
    const failure = await rejection(page.client.sendFile(file));
    expect(failure).toMatchObject({ code: 'invalid_input', field: 'file', localId: undefined });
    expect(failure).not.toHaveProperty('problem');
    await w.settle();
    expect(page.calls).toHaveLength(calls);
    expect(file.bytes).not.toHaveBeenCalled();
    expect(page.messages()).toEqual([]);
    // Texts go as ever.
    await page.client.send('hello');
    expect(shown(page)).toEqual(['|hello|sent']);
  });

  it('refused: before the start and after the end', async () => {
    const w = createWorld();
    const page = w.page();
    expect(await rejection(page.client.sendFile(fileOf()))).toMatchObject({ code: 'not_started' });
    await page.open();
    page.client.stop();
    expect(await rejection(page.client.sendFile(fileOf()))).toMatchObject({ code: 'not_started' });
    expect(page.steps).not.toContain('start');
  });

  it('unreadable: a file whose bytes never come is failed after two minutes, and the next goes', async () => {
    const { w, page } = await opened();
    const failure = rejection(
      page.client.sendFile({ ...fileOf(), bytes: () => never<Uint8Array>() }),
    );
    const next = page.client.sendFile(fileOf('b.txt'));
    await w.advance(2 * MINUTE - 1);
    expect(shown(page)).toEqual(['a.txt||sending', 'b.txt||sending']);
    expect(work(page)).toEqual([]);
    await w.advance(1);
    expect(await failure).toMatchObject({
      code: 'invalid_input',
      field: 'file',
      localId: 'local:1',
    });
    await next;
    expect(work(page)).toEqual(['hash', 'start', 'put', 'post']);
    expect(w.server.messages().map((m) => m.file)).toEqual(['b.txt']);
  });

  it.each([
    ['cannot be read', () => Promise.reject(new Error('NotReadableError /home/visitor/a.txt'))],
    ['has another size now', async () => new Uint8Array(3)],
  ])('unreadable: a file that %s is failed without a call', async (_name, bytes) => {
    const { w, page } = await opened();
    const calls = page.calls.length;
    const failure = await failing(w, page, { ...fileOf(), bytes });
    expect(failure).toEqual({
      code: 'invalid_input',
      field: 'file',
      retryAfterMs: undefined,
      localId: 'local:1',
      message: 'invalid_input',
    });
    expect(page.calls).toHaveLength(calls);
    expect(shown(page)).toEqual(['a.txt||failed']);
  });
});
