// The code around every script run (design part 19, 2.6 and 4.1), the same file in the
// Cloudflare sandbox and in the local stand-in. Plain JavaScript that imports one thing, the
// platform's `AsyncLocalStorage` (it is uploaded alone beside `worker.mjs` or `node.mjs` and
// `script.mjs`), and reads no environment: everything it knows comes from the run request.
//
// `runOnce(request, opts?)` guards `fetch` so only the run's API origin is reachable and every
// call is counted, builds `ctx` (the SDK of `@erp/script-sdk`), captures the console, loads the
// script, calls its default export and checks the output. `opts.load` replaces the literal
// import of the script in tests only; the entries never pass it.
// Every run has its own state, and whatever a run starts (timers, promises) stays tied to it: when
// it ends, or when the next run takes its place, its guard refuses, its lines are dropped and its
// timers are stopped, whichever run is live by then. The platform's own `fetch` and console are
// never written back where a script could take them (finding R2-2).
//
// `runText(request, deliver)` is what the entries use: it hands over the answer as finished JSON
// text. A script may replace any built-in, so the way from its end to that text asks none of them:
// the text is put together from primitive strings and numbers (`JSON.stringify` of a string looks up
// no `toJSON`), on objects without a prototype, and is handed over by a call and not by a promise,
// which would look for a `then` on whatever it is given. What the text says of a run is still the
// word of the script's process: `@erp/script-sandbox` and the dispatch Worker hold it to the limits.

import { AsyncLocalStorage } from 'node:async_hooks';

// ---------- native pieces, taken before any script code runs ----------
// A script runs in the same global scope and could patch `URL`, `Request` or their getters to
// make a check see one address while the real `fetch` sends to another; the checks use these.

// The platform's `fetch`, taken once here: a run sends through this one, never through whatever
// `globalThis.fetch` holds when it starts (in a reused isolate that can be the closed guard of an
// earlier, overlapping run).
const nativeFetch = globalThis.fetch;
const NativeURL = URL;
const NativeRequest = Request;
/** The getter `name` of `proto`, wherever on its chain: workerd's `Response` inherits `body`. */
function getter(proto, name) {
  for (let at = proto; at !== null; at = Object.getPrototypeOf(at)) {
    const own = Object.getOwnPropertyDescriptor(at, name);
    if (own) return own.get;
  }
  throw new TypeError(`the platform has no ${name}`);
}
const requestUrlOf = getter(Request.prototype, 'url');
const urlOriginOf = getter(URL.prototype, 'origin');
const urlProtocolOf = getter(URL.prototype, 'protocol');
const urlUsernameOf = getter(URL.prototype, 'username');
const urlPasswordOf = getter(URL.prototype, 'password');
const responseStatusOf = getter(Response.prototype, 'status');
const responseTypeOf = getter(Response.prototype, 'type');
const responseBodyOf = getter(Response.prototype, 'body');
const apply = Reflect.apply;
const charCodeAt = String.prototype.charCodeAt;
const sliceText = String.prototype.slice;
const NativeString = String;
const stringify = JSON.stringify;
const parse = JSON.parse;
const isArray = Array.isArray;
const isInteger = Number.isInteger;
const requestTextOf = Request.prototype.text;
const responseTextOf = Response.prototype.text;
const execRegExp = RegExp.prototype.exec;
const freeze = Object.freeze;
const defineProperty = Object.defineProperty;
const NativePromise = Promise;
const setOn = Reflect.set;
const now = Date.now;
const nativeCrypto = crypto;
const { getRandomValues } = nativeCrypto;
const TIMERS = [
  ['setTimeout', setTimeout, clearTimeout, false],
  ['setInterval', setInterval, clearInterval, true],
  ['setImmediate', setImmediate, clearImmediate, false],
];

/**
 * A promise of the platform or of this file, safe to `await`: without a `constructor` of its own
 * the `await` would ask `Promise.prototype`, where a script could have put one that hands the
 * value to its own `then`.
 */
export const own = (promise) =>
  defineProperty(promise, 'constructor', { __proto__: null, value: NativePromise });

/** The text of a request, read with nothing a script could have replaced. */
export const textOfRequest = (request) => own(apply(requestTextOf, request, []));

// ---------- the run something belongs to ----------

// Timers and promise callbacks carry the run they were made in, so code a run left behind is told
// from the run that is live when it wakes up.
const runs = new AsyncLocalStorage();
const { getStore, run: runWithin } = runs;
const currentRun = () => apply(getStore, runs, []);

/** Ends a run for good: nothing it left behind can call, log or wake up again. */
function closeRun(run) {
  run.closed = true;
  for (const n in run.timers) {
    const { stop, id } = run.timers[n];
    apply(stop, globalThis, [id]);
  }
  run.timers = { __proto__: null };
}

/** `start` for scripts: the timer belongs to the run that made it and ends with it. */
function ownTimer(start, stop, repeats) {
  return function timer(...args) {
    const callback = args[0];
    const run = currentRun();
    if (run === undefined || typeof callback !== 'function') {
      return apply(start, globalThis, args);
    }
    if (run.closed) return undefined;
    run.lastTimer += 1;
    const n = run.lastTimer;
    args[0] = function fire(...given) {
      if (!repeats) delete run.timers[n];
      if (!run.closed) apply(callback, this, given);
    };
    const id = apply(start, globalThis, args);
    run.timers[n] = { __proto__: null, stop, id };
    return id;
  };
}

// ---------- what a script sees ----------

// Every global a script may see, by name. A list of what is allowed, never of what is dangerous: a
// name the platform adds later is not there until somebody has judged it. On it are the language
// itself and the parts of the web platform that only compute or hold data. The only way to the
// network is `fetch` (the guard of the run) and the only output is `console` (the run's log).
// Not on it, for instance: `WebSocket`, `EventSource`, `navigator` (`sendBeacon`), `caches`,
// `reportError` (the platform's log), `process` (its `getBuiltinModule` hands out sockets),
// `Cloudflare` and `scheduler`.
export const SCRIPT_GLOBALS = [
  // The run's own.
  ...['fetch', 'console'],
  // The language.
  ...['globalThis', 'undefined', 'NaN', 'Infinity', 'Object', 'Function', 'Boolean', 'Symbol'],
  ...['Number', 'BigInt', 'Math', 'Date', 'Temporal', 'String', 'RegExp', 'Array', 'Map', 'Set'],
  ...['WeakMap', 'WeakSet', 'WeakRef', 'FinalizationRegistry', 'Iterator', 'AsyncIterator'],
  ...['ArrayBuffer', 'SharedArrayBuffer', 'Atomics', 'DataView', 'Int8Array', 'Uint8Array'],
  ...['Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array'],
  ...['BigInt64Array', 'BigUint64Array', 'Float16Array', 'Float32Array', 'Float64Array'],
  ...['Promise', 'Proxy', 'Reflect', 'JSON', 'Intl', 'DisposableStack', 'AsyncDisposableStack'],
  ...['Error', 'AggregateError', 'EvalError', 'RangeError', 'ReferenceError', 'SuppressedError'],
  ...['SyntaxError', 'TypeError', 'URIError', 'parseInt', 'parseFloat', 'isNaN', 'isFinite'],
  ...['encodeURI', 'encodeURIComponent', 'decodeURI', 'decodeURIComponent', 'escape', 'unescape'],
  // Present, and refused by the compiler and by the Workers runtime.
  ...['eval', 'WebAssembly'],
  // Time.
  ...['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate'],
  ...['clearImmediate', 'queueMicrotask', 'performance'],
  // Data and events. (Node's own `fetch` looks up `Buffer`, which holds bytes, and `global`, which is
  // `globalThis` again.)
  ...[
    'self',
    'global',
    'URL',
    'URLSearchParams',
    'URLPattern',
    'Headers',
    'Request',
    'Response',
    'FormData',
  ],
  ...[
    'Buffer',
    'Blob',
    'File',
    'TextEncoder',
    'TextDecoder',
    'TextEncoderStream',
    'TextDecoderStream',
  ],
  ...['atob', 'btoa', 'structuredClone', 'crypto', 'Crypto', 'SubtleCrypto', 'CryptoKey'],
  ...['AbortController', 'AbortSignal', 'Event', 'EventTarget', 'CustomEvent', 'DOMException'],
  ...['QuotaExceededError', 'CompressionStream', 'DecompressionStream', 'ReadableStream'],
  ...['ReadableStreamDefaultReader', 'ReadableStreamBYOBReader', 'ReadableStreamBYOBRequest'],
  ...['ReadableStreamDefaultController', 'ReadableByteStreamController', 'WritableStream'],
  ...['WritableStreamDefaultWriter', 'WritableStreamDefaultController', 'TransformStream'],
  ...['TransformStreamDefaultController', 'ByteLengthQueuingStrategy', 'CountQueuingStrategy'],
];

/**
 * Takes every global that is not on the list away, on `globalThis` and on its whole prototype
 * chain (in the Workers runtime `fetch` and the classes live there, so replacing the own property
 * would only cover them). The entries call it once at load, after they took what they need and
 * before any script is loaded; it throws, so no script ever runs, when a name cannot be taken
 * away. `keep` names what a stand-in leaves its scripts beside the list.
 *
 * The platform's console goes with them: in its place stands an object of ours with silent
 * methods, and a run puts its capture on those that write lines. So no method, listed here or not,
 * is ever the platform's.
 */
export function closeGlobals(keep = []) {
  const listed = { __proto__: null };
  for (const name of SCRIPT_GLOBALS) listed[name] = true;
  // The platform's own `fetch` and console go too, wherever they are.
  listed.fetch = false;
  listed.console = false;
  // And the timers, which are replaced by ones that end with their run.
  for (const [name] of TIMERS) listed[name] = false;
  for (const name of keep) listed[name] = true;
  const end = [Object.prototype, EventTarget.prototype];
  for (let at = globalThis; at !== null && !end.includes(at); at = Object.getPrototypeOf(at)) {
    for (const name of Object.getOwnPropertyNames(at)) {
      if (listed[name] !== true && !Reflect.deleteProperty(at, name)) {
        throw new TypeError(`the global ${name} cannot be taken away`);
      }
    }
  }
  const silent = {};
  for (const name of [...CONSOLE_LINES, 'assert', ...CONSOLE_SILENT]) silent[name] = () => {};
  globalThis.console = silent;
  for (const [name, start, stop, repeats] of TIMERS) {
    globalThis[name] = ownTimer(start, stop, repeats);
  }
}

// ---------- limits that every version has (design 2.9) ----------

const DEFAULT_CALLS = 50;
const LOG_LINES = 200;
const LOG_LINE_BYTES = 2048;
const LOG_BYTES = 16_384;
const LOG_TRUNCATED = '[log truncated]';
const OUTPUT_BYTES = 1_048_576;
const MESSAGE_CHARS = 500;
/** The console methods whose arguments are lines of the run's log. */
const CONSOLE_LINES = [
  ...['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'dirxml', 'table'],
  ...['group', 'groupCollapsed'],
];
/** The other methods of a console: they are there, and do and write nothing. */
const CONSOLE_SILENT = [
  ...['groupEnd', 'clear', 'count', 'countReset', 'time', 'timeLog', 'timeEnd', 'timeStamp'],
  ...['profile', 'profileEnd'],
];

// ---------- errors a script can meet ----------

/** A call the run may not make: another origin, a redirect, or a call after the run ended. */
export class ScriptBlockedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ScriptBlockedError';
    this.code = 'blocked';
  }
}

/** A limit of the run was reached; `limit` names it (`calls`). */
export class ScriptLimitError extends Error {
  constructor(limit) {
    super(`script limit reached: ${limit}`);
    this.name = 'ScriptLimitError';
    this.code = `limit_${limit}`;
    this.limit = limit;
  }
}

/** A non-2xx answer of the platform's API. */
export class ScriptApiError extends Error {
  constructor(code, status, message, issues) {
    super(message);
    this.name = 'ScriptApiError';
    this.code = code;
    this.status = status;
    if (issues !== undefined) this.issues = issues;
  }
}

// ---------- small helpers ----------

/**
 * Cuts `value` (as text) to at most `max` UTF-8 bytes without splitting a character and answers
 * `{ text, bytes }`. Counts with the native string methods taken above and stops at `max`: typed
 * arrays, `Array.from` and their getters can be patched by the script (a `length` getter that
 * answers 0 would lift every log and output limit), and a huge text is never walked to its end.
 * A lone surrogate counts 3 bytes, as `TextEncoder` writes it (U+FFFD).
 */
function cutBytes(value, max) {
  const text = NativeString(value);
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const c = apply(charCodeAt, text, [i]);
    let size = 3;
    let width = 1;
    if (c < 0x80) size = 1;
    else if (c < 0x800) size = 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const next = apply(charCodeAt, text, [i + 1]);
      if (next >= 0xdc00 && next <= 0xdfff) {
        size = 4;
        width = 2;
      }
    }
    if (bytes + size > max) return { text: apply(sliceText, text, [0, i]), bytes };
    bytes += size;
    i += width - 1;
  }
  return { text, bytes };
}

/** Cuts `value` (as text) to at most `max` characters (code points), with native methods only. */
function cutChars(value, max) {
  const text = NativeString(value);
  let chars = 0;
  for (let i = 0; i < text.length; i++) {
    if (chars === max) return apply(sliceText, text, [0, i]);
    const c = apply(charCodeAt, text, [i]);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const next = apply(charCodeAt, text, [i + 1]);
      if (next >= 0xdc00 && next <= 0xdfff) i += 1;
    }
    chars += 1;
  }
  return text;
}

const isPlainObject = (v) => typeof v === 'object' && v !== null && !isArray(v);

function messageOf(err) {
  try {
    if (err instanceof Error) return NativeString(err.message);
    return NativeString(err);
  } catch {
    return 'unknown error';
  }
}

// ---------- newId ----------
// Ported from packages/db/src/id.ts (`newId` of `@erp/db/id`) as plain JavaScript, the same
// algorithm: a UUID version 7 (RFC 9562), 48 bits of milliseconds, then a 12-bit counter that
// keeps ids made in the same millisecond in creation order, then 62 random bits.

let lastMs = 0;
let counter = 0;

const hex = (n, width) => n.toString(16).padStart(width, '0');

export function newId() {
  const random = new Uint8Array(10);
  apply(getRandomValues, nativeCrypto, [random]);
  const rnd = (i) => random[i] ?? 0;

  let ms = now();
  if (ms > lastMs) {
    lastMs = ms;
    // Start below the middle of the counter range so a burst has room to count up.
    counter = ((rnd(8) << 8) | rnd(9)) & 0x7ff;
  } else {
    // Same millisecond, or the clock stepped back: keep the last time and count on.
    ms = lastMs;
    counter += 1;
    if (counter > 0xfff) {
      lastMs += 1;
      ms = lastMs;
      counter = 0;
    }
  }

  const time = hex(ms, 12);
  const variant = (rnd(0) & 0x3f) | 0x80;
  const tail = [1, 2, 3, 4, 5, 6, 7].map((i) => hex(rnd(i), 2)).join('');
  return `${time.slice(0, 8)}-${time.slice(8)}-7${hex(counter, 3)}-${hex(variant, 2)}${tail.slice(0, 2)}-${tail.slice(2)}`;
}

// ---------- the run token ----------
// `erps1_<tenant id, 32 hex>_<invocation id, 32 hex>_<secret, 43 base64url>` (design 2.12). The
// runtime only reads the tenant id for `ctx.tenant.id`; the platform checks the token.

const TOKEN = /^erps1_([0-9a-f]{32})_[0-9a-f]{32}_[A-Za-z0-9_-]{43}$/;

export function tenantIdFromToken(token) {
  const m = typeof token === 'string' ? apply(execRegExp, TOKEN, [token]) : null;
  if (!m) return '';
  const part = (from, to) => apply(sliceText, m[1], [from, to]);
  return `${part(0, 8)}-${part(8, 12)}-${part(12, 16)}-${part(16, 20)}-${part(20, 32)}`;
}

// ---------- logs ----------

/** One value as log text: strings as they are, everything else JSON with a cycle guard. */
function formatValue(value) {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  const ancestors = [];
  try {
    const text = stringify(value, function replace(_key, v) {
      if (typeof v === 'bigint') return `${v}n`;
      if (typeof v === 'function') return `[Function${v.name ? ` ${v.name}` : ''}]`;
      if (typeof v === 'symbol') return String(v);
      if (v instanceof Error) return `${v.name}: ${v.message}`;
      if (typeof v !== 'object' || v === null) return v;
      // `this` is the object holding `v`: drop the ancestors that are not on its path.
      while (ancestors.length > 0 && ancestors[ancestors.length - 1] !== this) ancestors.pop();
      if (ancestors.includes(v)) return '[Circular]';
      ancestors.push(v);
      return v;
    });
    return text === undefined ? String(value) : text;
  } catch {
    try {
      return String(value);
    } catch {
      return '[unprintable]';
    }
  }
}

/** The lines are kept as JSON text: an array could be filled through a setter of the script's. */
function createLog() {
  let json = '';
  let count = 0;
  let bytes = 0;
  let truncated = false;
  const add = (line) => {
    json += `${count === 0 ? '' : ','}${stringify(line)}`;
    count += 1;
  };
  return {
    text: () => `[${json}]`,
    write(values) {
      if (truncated) return;
      let cut;
      try {
        // Put together by hand: a script may have replaced the methods of arrays.
        let text = '';
        for (let i = 0; i < values.length; i++) {
          text += `${i === 0 ? '' : ' '}${formatValue(values[i])}`;
        }
        cut = cutBytes(text, LOG_LINE_BYTES);
      } catch {
        cut = { text: '[unprintable]', bytes: 13 };
      }
      const line = cut.text;
      const size = cut.bytes;
      if (count >= LOG_LINES || bytes + size > LOG_BYTES) {
        truncated = true;
        add(LOG_TRUNCATED);
        return;
      }
      add(line);
      bytes += size;
    },
  };
}

// ---------- the fetch guard ----------

/** The origin a run may call, or null when the API base is not an http(s) URL. */
function originOf(apiBase) {
  try {
    const url = new NativeURL(String(apiBase));
    const protocol = apply(urlProtocolOf, url, []);
    const origin = apply(urlOriginOf, url, []);
    if ((protocol !== 'https:' && protocol !== 'http:') || origin === 'null') return null;
    return origin;
  } catch {
    return null;
  }
}

function createGuard(realFetch, apiOrigin, maxCalls, state) {
  return async function fetch(input, init) {
    // Every check runs before the first await, so calls started together are counted in turn.
    if (state.closed) throw new ScriptBlockedError('fetch refused: the run has ended');
    // One native Request built from what the script gave: the address checked below is the
    // address of the very object that is sent.
    let request;
    try {
      request = new NativeRequest(input, init);
    } catch (err) {
      throw new ScriptBlockedError(`fetch refused: ${messageOf(err)}`);
    }
    const href = apply(requestUrlOf, request, []);
    let url;
    try {
      url = new NativeURL(href);
    } catch {
      throw new ScriptBlockedError('fetch refused: not an absolute URL');
    }
    const protocol = apply(urlProtocolOf, url, []);
    if (
      apiOrigin === null ||
      // A `blob:` URL has the origin of the URL inside it, so the origin alone is not enough.
      (protocol !== 'https:' && protocol !== 'http:') ||
      apply(urlOriginOf, url, []) !== apiOrigin ||
      apply(urlUsernameOf, url, []) !== '' ||
      apply(urlPasswordOf, url, [])
    ) {
      throw new ScriptBlockedError('fetch refused: only the platform API may be called');
    }
    if (state.calls >= maxCalls) {
      state.limitHit = true;
      throw new ScriptLimitError('calls');
    }
    state.calls += 1;
    // Never follow a redirect: it could leave the API origin. workerd accepts only `follow` or
    // `manual`, so the answer of a redirect comes back here and is refused.
    const response = await own(
      apply(realFetch, globalThis, [
        new NativeRequest(request, { __proto__: null, redirect: 'manual' }),
      ]),
    );
    const status = apply(responseStatusOf, response, []);
    const redirected =
      apply(responseTypeOf, response, []) === 'opaqueredirect' || (status >= 300 && status < 400);
    if (redirected || state.closed) {
      const body = apply(responseBodyOf, response, []);
      if (body) body.cancel().catch(() => {});
      throw new ScriptBlockedError(
        redirected
          ? 'fetch refused: redirects are not followed'
          : 'fetch refused: the run has ended',
      );
    }
    return response;
  };
}

// ---------- ctx ----------

/** Reads `{ code, message?, issues? }` or the oRPC envelope `{ json: { code, status, … } }`. */
function apiErrorOf(httpStatus, data) {
  let src = isPlainObject(data) ? data : {};
  if (isPlainObject(src.json)) src = src.json;
  const code = typeof src.code === 'string' && src.code !== '' ? src.code : `HTTP_${httpStatus}`;
  const status = Number.isInteger(src.status) ? src.status : httpStatus;
  const message = typeof src.message === 'string' && src.message !== '' ? src.message : code;
  const raw = Array.isArray(src.issues)
    ? src.issues
    : isPlainObject(src.data) && Array.isArray(src.data.issues)
      ? src.data.issues
      : undefined;
  const issues = raw?.filter(isPlainObject).map((issue) => ({
    path: Array.isArray(issue.path) ? issue.path.join('.') : String(issue.path ?? ''),
    code: String(issue.code ?? ''),
  }));
  return new ScriptApiError(code, status, message, issues);
}

const PROCEDURE = /^[A-Za-z][A-Za-z0-9_-]*(\.[A-Za-z][A-Za-z0-9_-]*)+$/;

function createCtx(request, guard, log) {
  let base = NativeString(request.apiBase ?? '');
  while (base.length > 0 && base[base.length - 1] === '/') {
    base = apply(sliceText, base, [0, base.length - 1]);
  }
  const token = NativeString(request.token ?? '');

  async function call(path, body) {
    // Objects without a prototype: a getter on `Object.prototype` would be asked with the token.
    const response = await own(
      guard(`${base}${path}`, {
        __proto__: null,
        method: 'POST',
        headers: {
          __proto__: null,
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: stringify(body ?? null),
      }),
    );
    const text = await own(apply(responseTextOf, response, []));
    let data;
    let parsed = true;
    try {
      data = text === '' ? null : parse(text);
    } catch {
      parsed = false;
    }
    if (response.ok) {
      if (!parsed) throw new ScriptApiError('invalid_response', response.status, 'not JSON');
      return data;
    }
    throw apiErrorOf(response.status, parsed ? data : null);
  }

  const record = (name, body) => call(`/records/${name}`, body);
  const withType = (query, typeId) => ({ ...(isPlainObject(query) ? query : {}), typeId });

  const run = request.run ?? {};
  return {
    input: request.input === undefined ? null : request.input,
    tenant: freeze({ id: tenantIdFromToken(request.token) }),
    run: freeze({
      id: run.id,
      key: run.key,
      attempt: run.attempt,
      trigger: run.trigger,
      readOnly: run.readOnly === true,
    }),
    records: freeze({
      list: (typeId, query) => record('list', withType(query, typeId)),
      async get(typeId, id) {
        try {
          return await record('get', { typeId, id });
        } catch (err) {
          if (err instanceof ScriptApiError && err.code === 'NOT_FOUND') return null;
          throw err;
        }
      },
      create: (typeId, values, opts) =>
        record(
          'create',
          isPlainObject(opts) && opts.id !== undefined
            ? { typeId, values, id: opts.id }
            : { typeId, values },
        ),
      update: (typeId, id, expectedVersion, values) =>
        record('update', { typeId, id, expectedVersion, values }),
      async remove(typeId, id, expectedVersion) {
        await record('remove', { typeId, id, expectedVersion });
      },
      search: (text, opts) => record('search', { ...(isPlainObject(opts) ? opts : {}), text }),
      totals: (typeId, query) => record('totals', withType(query, typeId)),
    }),
    connectors: freeze({
      call: (connection, operation, input) =>
        call('/scriptApi/connector', { connection, operation, input }),
    }),
    async api(path, body) {
      if (typeof path !== 'string' || !PROCEDURE.test(path)) {
        throw new TypeError('ctx.api: the path is a procedure name such as "publicApi.schema"');
      }
      return call(`/${path.split('.').join('/')}`, body);
    },
    log: (...values) => log.write(values),
    newId,
  };
}

// ---------- the output ----------

/** How a run ended; `outputText` is JSON. No prototype: a missing part is never the script's. */
const failure = (status, errorCode, errorMessage) => ({
  __proto__: null,
  status,
  errorCode,
  errorMessage,
});
const success = (outputText) => ({ __proto__: null, status: 'ok', outputText });

/** The answer as JSON text, of primitives only. */
function answerText(end, logsText, calls) {
  let text = `{"status":${stringify(end.status)}`;
  if (end.outputText !== undefined) text += `,"output":${end.outputText}`;
  text += `,"logs":${logsText},"calls":${calls},"hosts":[]`;
  if (end.errorCode !== undefined) text += `,"errorCode":${stringify(end.errorCode)}`;
  if (end.errorMessage !== undefined) text += `,"errorMessage":${stringify(end.errorMessage)}`;
  return `${text}}`;
}

/** The answer of a run that has none of its own (the entries' failures). */
export function failureText(errorCode, errorMessage) {
  const message = errorMessage === undefined ? undefined : cutChars(errorMessage, MESSAGE_CHARS);
  return answerText(failure('error', errorCode, message), '[]', 0);
}

function outputAnswer(result) {
  if (result === undefined) return success('null');
  let text;
  try {
    text = stringify(result, (_key, v) => {
      if (typeof v === 'function' || typeof v === 'bigint' || typeof v === 'symbol') {
        throw new TypeError(`a ${typeof v} is not JSON`);
      }
      if (typeof v === 'number' && !Number.isFinite(v)) throw new TypeError(`${v} is not JSON`);
      return v;
    });
  } catch (err) {
    const message = cutChars(`the output is not JSON: ${messageOf(err)}`, MESSAGE_CHARS);
    return failure('error', 'output_invalid', message);
  }
  if (text === undefined) return failure('error', 'output_invalid', 'the output is not JSON');
  if (cutBytes(text, OUTPUT_BYTES).text.length < text.length) {
    return failure('limit', 'output_too_large', `the output is over ${OUTPUT_BYTES} bytes`);
  }
  return success(text);
}

const scriptError = (message) => failure('error', 'script_error', cutChars(message, MESSAGE_CHARS));

// ---------- the run ----------

/**
 * Runs the script once. `request = { input, token, apiBase, limits, run }` (design 4.1).
 * Answers `{ status, output?, logs, calls, hosts, errorCode?, errorMessage? }`; never throws for
 * anything the script does. The object itself is for a caller that trusts the script (the tests);
 * an entry sends the text of `runText`.
 */
export async function runOnce(request, opts) {
  let text;
  await runText(
    request,
    (answer) => {
      text = answer;
    },
    opts,
  );
  return parse(text);
}

/**
 * Runs the script once and calls `deliver(text)` with the answer of `runOnce` as JSON text.
 * `opts.started(end)` gets the function that ends the run from outside (`worker.mjs`, when the next
 * run takes the place of one that never settled).
 */
export async function runText(request, deliver, opts) {
  const req = isPlainObject(request) ? request : {};
  const limits = isPlainObject(req.limits) ? req.limits : {};
  const maxCalls = isInteger(limits.calls) && limits.calls >= 0 ? limits.calls : DEFAULT_CALLS;
  const log = createLog();
  const run = {
    __proto__: null,
    closed: false,
    calls: 0,
    limitHit: false,
    timers: { __proto__: null },
    lastTimer: 0,
    guard: undefined,
    log,
  };
  const guard = createGuard(nativeFetch, originOf(req.apiBase), maxCalls, run);
  run.guard = guard;
  opts?.started?.(() => closeRun(run));
  // The globals act for the run that calls them, which code left behind by an earlier run never
  // is: it meets the closed state of its own. A line of a run that is over is dropped.
  const globalFetch = function fetch(input, init) {
    return (currentRun() ?? run).guard(input, init);
  };
  const capture = (...values) => {
    const at = currentRun() ?? run;
    if (!at.closed) at.log.write(values);
  };
  let answer;
  try {
    const execute = async () => {
      try {
        // `Reflect.set` does not throw where a script froze a global of ours: that one goes on
        // working, because it acts for the run that calls it.
        setOn(globalThis, 'fetch', globalFetch);
        for (let i = 0; i < CONSOLE_LINES.length; i++) setOn(console, CONSOLE_LINES[i], capture);
        setOn(console, 'assert', (holds, ...values) => {
          if (!holds) capture(...values);
        });
        const ctx = createCtx(req, guard, log);
        const mod = opts?.load ? await opts.load() : await import('./script.mjs');
        const main = mod?.default;
        if (typeof main !== 'function')
          return scriptError('the script has no default export function');
        return outputAnswer(await main(ctx));
      } catch (err) {
        return scriptError(messageOf(err));
      }
    };
    answer = await own(apply(runWithin, runs, [run, execute]));
    if (run.limitHit) {
      answer = failure('limit', 'limit_calls', `more than ${maxCalls} calls`);
    }
  } finally {
    // Nothing is put back, and no global is read again (finding R2-2): our `fetch` and console
    // methods stay where they are. Writing the platform's own back would hand them to the script:
    // to a setter it put there, to a `console` it replaced, or to code it left behind that reads
    // the global after the run. A caller that trusts the script and shares its globals with it
    // (the tests in process) puts its own back itself.
    closeRun(run);
  }
  deliver(answerText(answer, log.text(), run.calls));
}
