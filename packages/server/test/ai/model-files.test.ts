// Pictures of a model turn (TIMPU3S01, Q40.450): how they go out on both routes, what is refused
// before any request, what they count on the stand-in, and that no byte of one reaches an error,
// the console or the test listener. No network: fetch is stubbed.
import { readFileSync } from 'node:fs';
import { inspect } from 'node:util';
import {
  APICallError,
  type generateText,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
} from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  type AiRoute,
  type AskModelInput,
  askModel,
  type ModelFile,
  type ModelTurn,
  ModelUnavailableError,
  requestRefusal,
  setMockFixtures,
  setModelTurnListenerForTests,
  usageBefore,
} from '../../src/adapters/model.ts';
import {
  checkFiles,
  cleanError,
  cleanMessage,
  fileTokens,
  MAX_FILE_BYTES,
  MAX_FILES,
  pictureTokens,
} from '../../src/adapters/model-files.ts';
import { clear, dishes, openedState, read, world } from '../intake/documents/extract-support.ts';

/** Changes what `generateText` gives; null: the SDK's own. */
const sdk = vi.hoisted(() => ({
  result: null as ((result: object) => object) | null,
}));
vi.mock('ai', async (importActual) => {
  const actual = await importActual<typeof import('ai')>();
  const generate = async (options: Parameters<typeof generateText>[0]) => {
    const result = await actual.generateText(options);
    return sdk.result ? sdk.result(result) : result;
  };
  return { ...actual, generateText: generate };
});

// ---------- small pictures, made by hand ----------

const MARKER = 'MARKER-in-the-picture';
const marked = Buffer.from(MARKER.repeat(12), 'latin1');

const uint32 = (value: number): number[] => [24, 16, 8, 0].map((shift) => (value >>> shift) & 255);
const PNG_START = [
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
];

const png = (width: number, height: number, rest: Uint8Array = marked): ModelFile => ({
  mediaType: 'image/png',
  bytes: Uint8Array.from([
    ...PNG_START,
    ...uint32(width),
    ...uint32(height),
    8,
    2,
    0,
    0,
    0,
    ...rest,
  ]),
});
const jpeg = (width: number, height: number, rest: Uint8Array = marked): ModelFile => ({
  mediaType: 'image/jpeg',
  bytes: Uint8Array.from([
    ...[0xff, 0xd8, 0xff, 0xc0, 0, 11, 8],
    ...uint32(height).slice(2),
    ...uint32(width).slice(2),
    ...[1, 1, 0x11, 0],
    ...rest,
  ]),
});
const base64 = (file: ModelFile): string => Buffer.from(file.bytes).toString('base64');

const picture = png(56, 28);
const photo = jpeg(28, 28);

// ---------- the provider ----------

interface Reply {
  status?: number;
  /** The answer's text; with `stop` other than `end_turn` it may be empty. */
  text?: string;
  stop?: string;
  /** Of an error: its message, made from the pictures of the request as they went out. */
  message?: (data: string) => string;
  type?: string;
  /** The raw body instead. */
  raw?: (data: string) => string;
  throws?: (data: string) => unknown;
}
type Block = Record<string, unknown> & { source?: { data: string } };
interface Body {
  messages: { role: string; content: Block[] }[];
}

const ROUTES = ['default', 'eu'] as const;

/** The body of a refused request, as Bedrock and as Anthropic write it. */
const refusal = (
  url: string,
  { type = 'invalid_request_error' }: Reply,
  message: string,
): object => (url.includes('bedrock') ? { message } : { type: 'error', error: { type, message } });

/** Turns both live routes on; `fetch` answers `replies` in turn, then `ok`. */
function live(...replies: Reply[]): { url: string; body: Body }[] {
  vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
  vi.stubEnv('AI_MODEL', 'claude-opus-5-5');
  vi.stubEnv('AI_BEDROCK_REGION', 'eu-central-1');
  vi.stubEnv('AI_BEDROCK_MODEL', 'eu.anthropic.claude-opus-5-5');
  vi.stubEnv('AI_BEDROCK_ACCESS_KEY_ID', 'AKIDTESTEU');
  vi.stubEnv('AI_BEDROCK_SECRET_ACCESS_KEY', 'secret-test');
  const seen: { url: string; body: Body }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown, init: { body: string }) => {
      const body = JSON.parse(init.body) as Body;
      const reply = replies[seen.length] ?? {};
      seen.push({ url: String(url), body });
      const data = body.messages.flatMap((m) => m.content.flatMap((c) => c.source?.data ?? []))[0];
      const echo = data ?? '';
      if (reply.throws) throw reply.throws(echo);
      const status = reply.status ?? 200;
      const text = reply.text ?? 'ok';
      const answer =
        status === 200
          ? {
              id: 'msg_1',
              type: 'message',
              role: 'assistant',
              model: 'answering-model',
              content: text === '' ? [] : [{ type: 'text', text }],
              stop_reason: reply.stop ?? 'end_turn',
              stop_sequence: null,
              usage: { input_tokens: 30, output_tokens: 12 },
            }
          : refusal(String(url), reply, reply.message?.(echo) ?? 'refused');
      return new Response(reply.raw ? reply.raw(echo) : JSON.stringify(answer), {
        status,
        // Also what a header repeats must not come out; and no wait before a retry.
        headers: {
          'content-type': 'application/json',
          'retry-after-ms': '0',
          'x-echo': echo.slice(0, 200),
        },
      });
    }),
  );
  return seen;
}

/** No setting at all: the stand-in, and a `fetch` that must not be called. */
function standIn() {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  return request;
}

const user = (content: string, files?: readonly ModelFile[]) => ({
  role: 'user' as const,
  content,
  ...(files ? { files } : {}),
});
const input = (extra: Partial<AskModelInput> = {}): AskModelInput => ({
  task: 'intake.extract',
  system: 'Read the picture.',
  messages: [user('What does it cost?', [picture])],
  tools: {},
  maxRetries: 0,
  ...extra,
});

const block = (file: ModelFile) => ({
  type: 'image',
  source: { type: 'base64', media_type: file.mediaType, data: base64(file) },
});
const text = (words: string) => ({ type: 'text', text: words });

beforeEach(() => {
  setMockFixtures([]);
  for (const name of [
    'AI_TASK_OVERRIDES',
    'AI_FALLBACK_MODEL',
    'AI_BEDROCK_FALLBACK_MODEL',
    'ANTHROPIC_API_KEY',
    'AI_MODEL',
    'AI_BEDROCK_REGION',
    'AI_BEDROCK_MODEL',
    'AI_BEDROCK_ACCESS_KEY_ID',
    'AI_BEDROCK_SECRET_ACCESS_KEY',
  ]) {
    vi.stubEnv(name, '');
  }
});

afterEach(() => {
  sdk.result = null;
  clear();
  setMockFixtures([]);
  setModelTurnListenerForTests(null);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('what goes out', () => {
  for (const route of ROUTES) {
    /** The content of the messages as they went out on this route. */
    const sent = async (messages: AskModelInput['messages']): Promise<Block[][]> => {
      const seen = live();
      const turn = await askModel(input({ route, messages }));
      expect(turn.text).toBe('ok');
      expect(seen).toHaveLength(1);
      expect(seen[0]?.url).toContain(route === 'eu' ? 'bedrock-runtime.eu-central-1' : 'anthropic');
      return (seen[0] as { body: Body }).body.messages.map((message) => message.content);
    };

    it(`files: a png goes out as an image block before the text, ${route}`, async () => {
      expect(await sent([user('What?', [picture])])).toEqual([[block(picture), text('What?')]]);
    });

    it(`files: a jpeg goes out with its own media type, ${route}`, async () => {
      expect(await sent([user('What?', [photo])])).toEqual([[block(photo), text('What?')]]);
    });

    it(`files: four pictures keep their order, then one text, ${route}`, async () => {
      const files = [photo, picture, png(1, 1), jpeg(3, 2)];
      expect(await sent([user('Compare.', files)])).toEqual([
        [...files.map(block), text('Compare.')],
      ]);
    });

    it(`files: each message keeps its own pictures, ${route}`, async () => {
      const contents = await sent([
        user('First', [picture]),
        { role: 'assistant', content: 'Seen.' },
        user('Second'),
        { role: 'assistant', content: 'Good.' },
        user('Third', [photo, picture]),
      ]);
      expect(contents).toEqual([
        [block(picture), text('First')],
        [text('Seen.')],
        [text('Second')],
        [text('Good.')],
        [block(photo), block(picture), text('Third')],
      ]);
    });

    it(`files: an empty list is a message without files, ${route}`, async () => {
      expect(await sent([user('What?', [])])).toEqual([[text('What?')]]);
    });

    it(`files: an empty content sends the pictures alone, ${route}`, async () => {
      expect(await sent([user('', [picture, photo])])).toEqual([[block(picture), block(photo)]]);
    });

    it(`files: real pictures from disk arrive byte for byte, ${route}`, async () => {
      const disk = (name: string) =>
        readFileSync(new URL(`../../../intake-docs/documents/files/${name}`, import.meta.url));
      const files: ModelFile[] = [
        { mediaType: 'image/png', bytes: disk('photo-01.png') },
        { mediaType: 'image/jpeg', bytes: disk('photo-03.jpg') },
      ];
      expect(await sent([user('What?', files)])).toEqual([[...files.map(block), text('What?')]]);
    });
  }

  it('files: go with a structured output, and its object comes back', async () => {
    const seen = live({ text: '{"price":4}' });
    const turn = await askModel(input({ output: z.object({ price: z.number() }) }));
    expect(turn.object).toEqual({ price: 4 });
    expect(seen[0]?.body.messages[0]?.content[0]).toEqual(block(picture));
  });

  it("files: the caller's arrays, messages and bytes are not changed", async () => {
    live();
    const bytes = Uint8Array.from(picture.bytes);
    const files = Object.freeze([Object.freeze({ mediaType: 'image/png' as const, bytes })]);
    const messages = Object.freeze([Object.freeze(user('What?', files))]);
    await askModel(input({ messages }));
    expect(bytes).toEqual(picture.bytes);
    expect(files[0]?.bytes).toBe(bytes);
  });

  it('files: the stand-in matches its fixtures on the text, in the same tick', async () => {
    standIn();
    const answers = ['one', 'two'].map((name) => {
      setMockFixtures([{ match: name, steps: [{ text: `answer ${name}` }] }]);
      return askModel(input({ messages: [user(`Number ${name}`, [picture])] }));
    });
    setMockFixtures([]);
    expect((await Promise.all(answers)).map((turn) => turn.text)).toEqual([
      'answer one',
      'answer two',
    ]);
  });
});

describe('what is refused before any request', () => {
  const sized = (length: number): ModelFile => {
    const bytes = new Uint8Array(length);
    bytes.set(png(10, 10).bytes);
    return { mediaType: 'image/png', bytes };
  };
  const gif = Uint8Array.from([...Buffer.from('GIF89a'), 9, 0, 9, 0, ...marked]);
  const cases: [string, readonly ModelFile[], RegExp][] = [
    ['more than four files', Array(5).fill(picture), /^model: 5 files in one message, at most 4$/],
    [
      'a file without bytes',
      [picture, { ...picture, bytes: new Uint8Array(0) }],
      /file 2 has no bytes$/,
    ],
    [
      'a file over the limit',
      [sized(MAX_FILE_BYTES + 1)],
      /file 1 has 3750001 bytes, at most 3750000$/,
    ],
    [
      'another media type',
      [{ mediaType: 'image/gif' as 'image/png', bytes: gif }],
      /file 1 is neither image\/jpeg nor image\/png$/,
    ],
    ['a jpeg stated as png', [{ ...photo, mediaType: 'image/png' }], /file 1 has no header/],
    ['a png stated as jpeg', [{ ...picture, mediaType: 'image/jpeg' }], /file 1 has no header/],
    [
      'bytes that are no picture',
      [{ mediaType: 'image/png', bytes: marked }],
      /file 1 has no header/,
    ],
    [
      'a header cut off before the size',
      [{ mediaType: 'image/png', bytes: picture.bytes.slice(0, 18) }],
      /file 1 has no header/,
    ],
    ['a picture without a height', [jpeg(20, 0)], /file 1 has no header/],
  ];
  for (const [name, files, message] of cases) {
    it(`refused: ${name}, live on both routes and on the stand-in`, async () => {
      const refusedBy = async (route: AiRoute): Promise<void> => {
        // Not the last message, so that every message is looked at.
        const messages = [user('Look', files), user('And?')];
        const error = await askModel(input({ route, messages, maxRetries: 2 })).then(
          () => null,
          (thrown: unknown) => thrown,
        );
        expect(error).toBeInstanceOf(Error);
        expect(error).not.toBeInstanceOf(ModelUnavailableError);
        expect((error as Error).constructor).toBe(Error);
        expect((error as Error).message).toMatch(message);
        expectClean(error, files);
      };
      const request = standIn();
      for (const route of ROUTES) await refusedBy(route);
      expect(request).not.toHaveBeenCalled();
      const seen = live();
      for (const route of ROUTES) await refusedBy(route);
      expect(seen).toHaveLength(0);
    });
  }

  it('refused: nothing at the limits themselves', () => {
    expect(MAX_FILES).toBe(4);
    expect(() => checkFiles([sized(MAX_FILE_BYTES), picture, photo, picture])).not.toThrow();
    expect(() => checkFiles([])).not.toThrow();
  });
});

describe('what a picture counts on the stand-in', () => {
  const inputTokens = async (messages: AskModelInput['messages']): Promise<number> => {
    standIn();
    return (await askModel(input({ messages }))).usage.input;
  };
  const estimated = (value: unknown): number => Math.ceil(JSON.stringify(value).length / 4);
  const system = Math.ceil('Read the picture.'.length / 4);

  it('counts: 1344 x 896 gives 1,536, and a started square is a whole one', () => {
    expect(pictureTokens({ width: 1344, height: 896 })).toBe(1536);
    expect(pictureTokens({ width: 1, height: 1 })).toBe(1);
    expect(pictureTokens({ width: 29, height: 28 })).toBe(2);
    expect(fileTokens(png(1344, 896))).toBe(1536);
    expect(fileTokens(jpeg(1344, 896))).toBe(1536);
  });

  it('counts: a message with files is its text form without them, and each file', async () => {
    const files = [png(1344, 896), jpeg(56, 28)];
    const plain = { role: 'user', content: 'What?' };
    expect(await inputTokens([user('What?', files)])).toBe(system + estimated(plain) + 1536 + 2);
  });

  it('counts: the size of the bytes does not matter', async () => {
    const small = await inputTokens([user('What?', [png(300, 200)])]);
    const large = await inputTokens([user('What?', [png(300, 200, new Uint8Array(1_000_000))])]);
    expect(large).toBe(small);
  });

  it('counts: no files, or an empty list, as before', async () => {
    const plain = { role: 'user', content: 'What?' };
    expect(await inputTokens([user('What?')])).toBe(system + estimated(plain));
    expect(await inputTokens([user('What?', [])])).toBe(system + estimated(plain));
  });
});

// ---------- leaks ----------

/** Everything somebody can read of a value: own and hidden properties, to the end. */
function reach(value: unknown, seen = new Set<unknown>()): string[] {
  if (typeof value === 'string') return [value];
  if ((typeof value !== 'object' && typeof value !== 'function') || value === null) return [];
  if (seen.has(value)) return [];
  seen.add(value);
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    const bytes = ArrayBuffer.isView(value)
      ? Buffer.from(value.buffer, value.byteOffset, value.byteLength)
      : Buffer.from(value);
    return [bytes.toString('latin1'), bytes.toString('base64')];
  }
  const found: string[] = [];
  for (const key of Reflect.ownKeys(value)) {
    found.push(String(key));
    const property = Object.getOwnPropertyDescriptor(value, key);
    if (property && 'value' in property) found.push(...reach(property.value, seen));
    else found.push(...reach((value as Record<PropertyKey, unknown>)[key], seen));
  }
  return found;
}

function expectClean(value: unknown, files: readonly ModelFile[] = [picture]): void {
  const all = [
    ...reach(value),
    inspect(value, { showHidden: true, depth: Number.POSITIVE_INFINITY, maxArrayLength: null }),
    JSON.stringify(value) ?? '',
    String(value),
  ].join('\n');
  expect(all).not.toContain('MARKER');
  // The marker as `inspect` and `JSON.stringify` write bytes: decimal, hexadecimal.
  expect(all).not.toMatch(/77,\s*65,\s*82,\s*75/);
  expect(all).not.toMatch(/4d ?41 ?52 ?4b/i);
  for (const file of files) {
    const data = base64(file).slice(0, 4_000);
    for (let at = 0; at + 12 <= data.length; at += 1) {
      const piece = data.slice(at, at + 12);
      if (all.includes(piece)) throw new Error(`a piece of the picture got out, at ${at}`);
    }
  }
}

/** Listens to everything the process says, and gives what was heard. */
function hear(): unknown[] {
  const heard: unknown[] = [];
  for (const name of ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir'] as const) {
    vi.spyOn(console, name).mockImplementation((...args: unknown[]) => void heard.push(args));
  }
  vi.spyOn(process, 'emitWarning').mockImplementation(
    (...args: unknown[]) => void heard.push(args),
  );
  return heard;
}

/** What a turn with the picture rejects with; it, the console and the listener hold nothing of it. */
async function leakless(
  replies: Reply[],
  extra: Partial<AskModelInput> = {},
  requests = 1,
): Promise<Error> {
  const heard = hear();
  const listener = vi.fn();
  setModelTurnListenerForTests(listener);
  const seen = live(...replies);
  const error = await askModel(input(extra)).then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(seen).toHaveLength(requests);
  for (const { body } of seen) expect(body.messages[0]?.content[0]).toEqual(block(picture));
  expect(error).toBeInstanceOf(Error);
  expectClean(error);
  expectClean(heard);
  expect(listener).not.toHaveBeenCalled();
  return error as Error;
}

const lines = (data: string, end: string): string => (data.match(/.{1,76}/g) ?? []).join(end);

describe('no byte of a picture gets out', () => {
  const repeated: [string, (data: string) => string][] = [
    ['in quotes', (data) => `messages.0.content.0: invalid image "${data}"`],
    ['in single quotes', (data) => `messages.0.content.0: invalid image '${data}' given`],
    ['without quotes', (data) => `messages.0.content.0: invalid image ${data} given`],
    ['broken by line breaks', (data) => `messages.0.content.0: invalid image ${lines(data, '\n')}`],
    ['broken by CR LF', (data) => `messages.0.content.0: invalid image ${lines(data, '\r\n')}`],
  ];
  for (const route of ROUTES) {
    for (const [how, message] of repeated) {
      it(`leak: a 400 that repeats the picture ${how}, ${route}`, async () => {
        const error = await leakless([{ status: 400, message }], { route });
        expect(APICallError.isInstance(error)).toBe(true);
        expect(error).toMatchObject({
          statusCode: 400,
          isRetryable: false,
          // The eu route's provider gives every error this type.
          data: { error: { type: route === 'eu' ? 'error' : 'invalid_request_error' } },
          url: '',
          requestBodyValues: {},
        });
        expect(error).toMatchObject({ responseBody: undefined, responseHeaders: undefined });
        expect(error.cause).toBeUndefined();
        expect(error.message).toMatch(/^messages\.0\.content\.0: invalid image/);
        expect(requestRefusal(error)).toBe('refused');
      });
    }

    it(`leak: an error thrown while result.output is read, ${route}`, async () => {
      // As the SDK does it: an answer that ended without a text has no output.
      const extra = { route, output: z.object({ price: z.number() }) };
      const none = await leakless([{ text: '', stop: 'max_tokens' }], extra);
      expect(NoOutputGeneratedError.isInstance(none)).toBe(true);
      expect(none.cause).toBeUndefined();
      // And any other error there, with the request in it.
      sdk.result = (result) =>
        new Proxy(result, {
          get: (target, key) => {
            if (key !== 'output') return Reflect.get(target, key, target);
            throw Object.assign(new RangeError(base64(picture)), { request: picture });
          },
        });
      const other = await leakless([{ text: '{"price":4}' }], extra);
      expect(other.message).toBe('model: a request with files failed (RangeError)');
    });

    it(`leak: a fallback ask that is refused, its first ask still counted, ${route}`, async () => {
      vi.stubEnv('AI_FALLBACK_MODEL', 'claude-fallback');
      vi.stubEnv('AI_BEDROCK_FALLBACK_MODEL', 'eu.anthropic.claude-fallback');
      const error = await leakless(
        [
          { text: '', stop: 'refusal' },
          { status: 400, message: (data) => `invalid image ${data}` },
        ],
        { route },
        2,
      );
      expect(APICallError.isInstance(error)).toBe(true);
      expect(usageBefore(error)).toMatchObject({ input: 30, output: 12 });
    });

    it(`leak: a RetryError that ends too large, ${route}`, async () => {
      const error = await leakless(
        [
          { status: 529, type: 'overloaded_error', message: (data) => `busy with ${data}` },
          { status: 400, message: (data) => `"${data}": prompt is too long: 9 > 8` },
        ],
        { route, maxRetries: 2 },
        2,
      );
      expect(APICallError.isInstance(error)).toBe(true);
      expect(requestRefusal(error)).toBe('too_large');
    });
  }

  it('leak: a provider that stays overloaded', async () => {
    const busy = { status: 529, message: (data: string) => `busy with ${data}` };
    const error = await leakless([busy, busy], { maxRetries: 1 }, 2);
    expect(error).toBeInstanceOf(ModelUnavailableError);
    expect(error).toMatchObject({ reason: 'provider', status: 529 });
  });

  it('leak: a connection that fails with the request as its cause', async () => {
    const throws = (data: string) =>
      new TypeError('fetch failed', { cause: new Error(`could not send ${data}`) });
    const error = await leakless([{ throws }]);
    expect(APICallError.isInstance(error)).toBe(true);
    expect(error).toMatchObject({ statusCode: undefined, isRetryable: true });
    expect(error.message).toBe('Cannot connect to API: could not send [data]');
  });

  it('leak: an answer that is no JSON', async () => {
    const error = await leakless([{ raw: (data) => `<html>${data}</html>` }]);
    expect(APICallError.isInstance(error)).toBe(true);
    expect(error).toMatchObject({ message: 'Invalid JSON response', statusCode: 200 });
  });

  it('leak: an answer that does not match the schema keeps its text and usage only', async () => {
    const error = await leakless([{ text: '{"price":"four"}' }], {
      output: z.object({ price: z.number() }),
    });
    expect(NoObjectGeneratedError.isInstance(error)).toBe(true);
    expect(error).toMatchObject({
      message: 'No object generated: response did not match schema.',
      text: '{"price":"four"}',
      finishReason: 'stop',
      usage: { inputTokens: 30, outputTokens: 12 },
      response: { id: 'msg_1', modelId: 'answering-model' },
    });
    expect(error.cause).toBeUndefined();
    expect(Object.keys((error as NoObjectGeneratedError).response ?? {}).sort()).toEqual([
      'id',
      'modelId',
      'timestamp',
    ]);
  });

  for (const name of ['TimeoutError', 'AbortError']) {
    it(`leak: a ${name} with the request as its cause`, async () => {
      const throws = (data: string) =>
        Object.assign(new Error(`stopped at ${data}`, { cause: { body: data } }), { name });
      const error = await leakless([{ throws }]);
      expect(error.name).toBe(name);
      expect(error.cause).toBeUndefined();
    });
  }

  it('leak: any other error is told by its name only', async () => {
    const error = await leakless([{ throws: (data) => new RangeError(`bad ${data}`) }]);
    expect(error.message).toBe('model: a request with files failed (RangeError)');
    const named = Object.assign(new Error('x'), { name: base64(picture) });
    expect(cleanError(named).message).toBe('model: a request with files failed (Error)');
    expect(cleanError(base64(picture)).message).toBe('model: a request with files failed (string)');
  });

  it('leak: the listener sees the files without their bytes, live and on the stand-in', async () => {
    const heard: [AskModelInput, ModelTurn][] = [];
    setModelTurnListenerForTests((seen, turn) => heard.push([seen, turn]));
    const said = hear();
    const asked = input({ messages: [user('One', [picture, photo]), user('Two')] });
    live();
    await askModel(asked);
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    for (const name of ['REGION', 'MODEL', 'ACCESS_KEY_ID', 'SECRET_ACCESS_KEY']) {
      vi.stubEnv(`AI_BEDROCK_${name}`, '');
    }
    await askModel(asked);
    expect(heard.map(([, turn]) => turn.model)).toEqual(['answering-model', 'mock']);
    for (const [seen] of heard) {
      expectClean(seen, [picture, photo]);
      const empty = new Uint8Array(0);
      expect(seen).toEqual({
        ...asked,
        messages: [
          user('One', [
            { mediaType: 'image/png', bytes: empty },
            { mediaType: 'image/jpeg', bytes: empty },
          ]),
          user('Two'),
        ],
      });
    }
    expectClean(said, [picture, photo]);
    expect(asked.messages[0]).toEqual(user('One', [picture, photo]));
  });

  it('leak: without files the listener gets the very same object', async () => {
    standIn();
    const listener = vi.fn();
    setModelTurnListenerForTests(listener);
    const asked = input({ messages: [user('One'), user('Two', [])] });
    await askModel(asked);
    expect(listener.mock.calls[0]?.[0]).toBe(asked);
  });

  it('leak: an input without files keeps its error as the SDK made it', async () => {
    live({ status: 400, message: () => 'refused: "the words"' });
    const error = await askModel(input({ messages: [user('Hi', [])] })).catch((e: unknown) => e);
    expect(error).toMatchObject({ message: 'refused: "the words"', statusCode: 400 });
    expect((error as APICallError).responseBody).toContain('the words');
    expect((error as APICallError).url).toContain('anthropic');
  });
});

describe('a cleaned error means what the original meant', () => {
  const data = base64(picture);
  /** What the reading of a document makes of a turn that throws `error`. */
  const outcome = async (error: unknown): Promise<unknown> => {
    world(() => {
      throw error;
    });
    const { ended, state, usage } = await read(dishes(20), openedState());
    clear();
    return { ended, state, usage };
  };
  const cases: [string, number, string, string, 'too_large' | 'refused'][] = [
    ['400 too long', 400, 'invalid_request_error', 'prompt is too long: 9 > 8', 'too_large'],
    [
      '400 too long behind a quote',
      400,
      'invalid_request_error',
      `"${data}": input is too long for the requested model.`,
      'too_large',
    ],
    [
      '400 too long behind 500 characters',
      400,
      'invalid_request_error',
      `${'some words '.repeat(60)}exceeds the context window`,
      'too_large',
    ],
    [
      '400 credit balance',
      400,
      'invalid_request_error',
      `Your credit balance is too low to access the API: "${data}"`,
      'refused',
    ],
    ['400 of a billing type', 400, 'billing_error', `Refused ${data}`, 'refused'],
    [
      '400 that repeats words about credit',
      400,
      'invalid_request_error',
      'refused: "your credit balance is too low"',
      'refused',
    ],
    ['401', 401, 'authentication_error', 'invalid x-api-key', 'refused'],
    ['413', 413, 'request_too_large', `Request exceeds the maximum size ${data}`, 'too_large'],
    ['422', 422, 'invalid_request_error', `cannot read ${data}`, 'refused'],
  ];
  for (const [name, status, type, message, refusal] of cases) {
    it(`leak: the cleaned ${name} is judged as the original`, async () => {
      const original = new APICallError({
        message,
        url: 'https://example.test',
        requestBodyValues: { data },
        statusCode: status,
        responseBody: data,
        responseHeaders: { echo: data },
        data: { type: 'error', error: { type, message } },
        cause: new Error(data),
      });
      const cleaned = cleanError(original);
      expectClean(cleaned);
      expect(requestRefusal(original)).toBe(refusal);
      expect(requestRefusal(cleaned)).toBe(refusal);
      expect(await outcome(cleaned)).toEqual(await outcome(original));
    });
  }

  it('leak: the outcomes compared above do differ between kinds', async () => {
    const ended = async (statusCode: number, message: string) =>
      (
        (await outcome(
          new APICallError({ message, url: '', requestBodyValues: {}, statusCode }),
        )) as { ended: string }
      ).ended;
    expect(await ended(400, 'credit balance is too low')).toBe('unavailable');
    expect(await ended(400, 'bad request')).toBe('done');
  });

  it('leak: cleanMessage keeps the words of the provider and drops the rest', () => {
    const run = 'A'.repeat(24);
    expect(cleanMessage(`bad ${run} here`)).toBe('bad [data] here');
    expect(cleanMessage(`bad ${'A'.repeat(23)} here`)).toBe(`bad ${'A'.repeat(23)} here`);
    expect(cleanMessage("it can't be read: 'words'")).toBe("it can't be read: ");
    for (const cut of ['"', '`', '<', '\n', '\r\n']) {
      expect(cleanMessage(`refused: ${cut}words`)).toBe('refused: ');
    }
    expect(cleanMessage('')).toBe('');
    expect(cleanMessage('"prompt is too long"')).toBe('prompt is too long');
    const long = cleanMessage('word '.repeat(200));
    expect(long).toHaveLength(500);
    // A cut inside a word would make `prompt is too long` of this.
    const near = `${'x '.repeat(241)}prompt is too longish`;
    expect(near.slice(0, 500)).toMatch(/too long$/);
    expect(cleanMessage(near)).toMatch(/too $/);
  });
});
