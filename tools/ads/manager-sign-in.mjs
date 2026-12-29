// node tools/ads/manager-sign-in.mjs <platform> --external-id <id> [--billing-id <id>]
//   --admin <https URL> [--paste] [--dry-run]
//
// Signs our company in at an advertising platform (autobuild/SPEC.md Q41.412) on the machine of a
// staff member, and hands the credential to `advertisingManagers.setCredential`: nobody copies,
// sees or stores it. In order:
//   1 the staff member signs in to the admin API as a browser does (email code, authenticator
//     code); the session is a cookie in this process and ends with the tool
//   2 the platform's address is printed; its answer comes to http://127.0.0.1:<port>/callback, or
//     is pasted into a prompt without echo where a platform takes no loopback address
//   3 the code is exchanged with our app's id and secret from this machine's environment
//   4 the credential goes to the admin API and "stored" is printed
//
// What may be printed: the platform's address (with the app's id and the `state`), codes, names of
// variables. Never a code of a sign-in, a token, a secret, an argument that was not understood or
// anything of an answer of either side. No file is written.
//
// The addresses, scopes and differences of the platforms are the connector definitions and
// `dialects.ts`, the requests and answers those of `flow.ts`; they are TypeScript and reach files
// plain node cannot load, so they come through tsx, as in tools/settings/docs.mjs.
import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const packages = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'packages');

export const USAGE = `usage: node tools/ads/manager-sign-in.mjs <platform> --external-id <id>
         [--billing-id <id>] --admin <https URL> [--paste] [--dry-run]

  <platform>     google, meta, microsoft, tiktok or linkedin
  --external-id  our manager account at the platform
  --billing-id   the account that pays, where the platform has one of its own
  --admin        the address of the admin site, https only
  --paste        paste the address the browser ends on (for Meta also: the system user's token)
                 into a prompt without echo; always so for meta, tiktok and linkedin
  --dry-run      print the steps and do nothing

Never give a credential as an argument: every user of the machine can read arguments.`;

/**
 * The port of the redirect address. Fixed, because Google compares the whole address with the
 * registered one; below the ports a system hands out by itself.
 */
export const LOOPBACK_PORT = 28741;
export const LOOPBACK_PATH = '/callback';
export const CALLBACK_WAIT_MS = 10 * 60_000;
/** The limits of a call to the admin API; the token call has those of its policy. */
const ADMIN_LIMITS = { timeoutMs: 30_000, maxResponseBytes: 262_144 };
/** The longest code taken from a platform, as in the platform's own callback. */
const MAX_CODE_LENGTH = 2048;

/**
 * The host name of the loopback address, where the platform takes one (docs/research/
 * advertising-sign-in.md, "Differs from the spec" 10: Microsoft ignores the port of `localhost`
 * only). The others get the platform's one registered callback, and the address is pasted.
 */
const LOOPBACK_HOST = { google: '127.0.0.1', microsoft: 'localhost' };
/** The platforms that give a token without an end instead of a refresh token. */
const ENDLESS = new Set(['meta', 'tiktok']);
/** The platform whose token can be made by hand, for a system user, and pasted. */
const TOKEN_BY_HAND = 'meta';
/**
 * The platform whose page lets a person grant some of the scopes only and whose answer then names
 * those (docs/research/advertising-sign-in.md, "Differs from the spec" 7). The answers of the
 * others say nothing sure about scopes.
 */
const SCOPES_BY_CHOICE = 'google';

/** What the tool says beside a code. A code without a line here stands alone. */
const HINTS = {
  arguments: `these arguments cannot be used\n${USAGE}`,
  no_terminal: 'the prompts need a terminal; nothing was sent',
  cancelled: 'stopped',
  port_in_use: `something else listens on port ${LOOPBACK_PORT} of 127.0.0.1`,
  callback_timeout: 'no answer of the platform within 10 minutes',
  email_code_refused: 'the admin site refused the email code',
  authenticator_code_refused: 'the admin site refused the authenticator code',
  authenticator_missing: 'set up your authenticator app on the admin site first',
  no_permission: 'your staff role lacks advertising.money; the platform was not asked',
  not_an_address: 'that is not the address the browser ended on',
  wrong_address: 'that is not the redirect address of this sign-in',
  wrong_state: 'that address belongs to another sign-in',
  oauth_bad_code: 'the address holds no usable code',
  no_refresh_token: 'the platform gave no refresh token; nothing was stored',
  scope_missing:
    'the platform gave fewer rights than asked for; sign in again and tick every one; nothing was stored',
  token_has_end: 'the platform gave a token that ends, it must never expire; nothing was stored',
  bad_token: 'that cannot be a token; nothing was stored',
  admin_not_configured:
    'the admin site has no key to encrypt the credential for; nothing was stored',
  sign_out_failed: 'the staff session was not ended; it ends by itself within 12 hours',
};

/** The one error of this tool: a code, never a text of a person, a platform or the admin site. */
export class SignInError extends Error {
  constructor(code, detail) {
    super(code);
    this.name = 'SignInError';
    this.code = code;
    this.detail = detail ?? HINTS[code];
  }
}
const stop = (code, detail) => {
  throw new SignInError(code, detail);
};

let library;
/** The server's own modules, once a process; `load()` is the first use of tsx (see the entry). */
const load = () => {
  library ??= loadLibrary();
  return library;
};
async function loadLibrary() {
  const { tsImport } = await import('tsx/esm/api');
  const from = (rel) => tsImport(pathToFileURL(join(packages, rel)).href, import.meta.url);
  const [types, flow, dialects, pkce, state, redirect, platforms, managers] = await Promise.all([
    from('server/src/connectors/types/index.ts'),
    from('server/src/connectors/oauth/flow.ts'),
    from('server/src/connectors/oauth/dialects.ts'),
    from('server/src/connectors/oauth/pkce.ts'),
    from('server/src/connectors/oauth/state.ts'),
    from('server/src/connectors/oauth/redirect.ts'),
    from('server/src/advertising/transport/platforms.ts'),
    from('api-contract-admin/src/advertising/managers.ts'),
  ]);
  return {
    ...types,
    ...flow,
    ...dialects,
    ...pkce,
    ...state,
    ...redirect,
    ...platforms,
    ...managers,
  };
}

// ---- the arguments ----

/** The arguments, or `arguments`; what was given is never repeated: it may be a credential. */
function readArgs(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        'external-id': { type: 'string' },
        'billing-id': { type: 'string' },
        admin: { type: 'string' },
        paste: { type: 'boolean', default: false },
        'dry-run': { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
  } catch {
    return stop('arguments');
  }
  const { values, positionals } = parsed;
  if (!values.help && positionals.length !== 1) stop('arguments');
  return {
    platform: positionals[0],
    externalId: values['external-id'],
    billingId: values['billing-id'] ?? null,
    admin: values.admin,
    paste: values.paste,
    dryRun: values['dry-run'],
    help: values.help,
  };
}

/** `text` as an address, or null; not `URL.canParse` (`packages/egress/src/url.ts` says why). */
function parseUrl(text) {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

/** The origin of `--admin`: https, and nothing but the site (no name, path or query). */
function adminOrigin(text) {
  const url = parseUrl(text ?? '') ?? stop('arguments');
  const bare = url.username === '' && url.password === '' && url.search === '' && url.hash === '';
  if (url.protocol !== 'https:' || !bare || url.pathname !== '/') stop('arguments');
  return url.origin;
}

// ---- the terminal ----

/**
 * Asks on a terminal: `prompt(question, { hidden, signal })`. The terminal is read raw, so nothing
 * typed is echoed by it (a visible answer is written back here) and an address longer than a
 * terminal's line of 4,096 characters arrives whole. What follows the end of the line is dropped.
 */
export function terminalPrompt(input, output) {
  return (question, { hidden = true, signal } = {}) =>
    new Promise((done, failed) => {
      if (input.isTTY !== true || typeof input.setRawMode !== 'function') {
        failed(new SignInError('no_terminal'));
        return;
      }
      let text = '';
      const end = (settle) => {
        input.off('data', onData);
        input.off('end', cancel);
        signal?.removeEventListener('abort', cancel);
        input.setRawMode(false);
        input.pause();
        output.write('\n');
        settle();
      };
      const cancel = () => end(() => failed(new SignInError('cancelled')));
      const onData = (chunk) => {
        for (const char of String(chunk)) {
          if (char === '\r' || char === '\n') return end(() => done(text.trim()));
          // Ctrl-C and Ctrl-D: a raw terminal sends no signal for them.
          if (char === '\u0003' || char === '\u0004') return cancel();
          if (char === '\u007f' || char === '\b') {
            if (text !== '' && !hidden) output.write('\b \b');
            text = text.slice(0, -1);
          } else if (char >= ' ') {
            text += char;
            if (!hidden) output.write(char);
          }
        }
      };
      if (signal?.aborted) {
        failed(new SignInError('cancelled'));
        return;
      }
      input.on('data', onData);
      input.on('end', cancel);
      signal?.addEventListener('abort', cancel);
      output.write(question);
      input.setEncoding('utf8');
      input.resume();
      // Last: on a terminal that is gone this ends the prompt at once, through the signal.
      input.setRawMode(true);
    });
}

/**
 * The signal that ends a run through its sign-out: Ctrl-C and the stop signals, and a terminal that
 * is gone. Node reports the last one as an `error` of a standard stream, which ends the process at
 * once, with the staff session still open, when nobody listens.
 */
export function stopSignal(machine) {
  const stopped = new AbortController();
  const stop = () => stopped.abort();
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) machine.on(name, stop);
  for (const stream of [machine.stdin, machine.stdout, machine.stderr]) stream.on('error', stop);
  return stopped.signal;
}

// ---- the loopback server ----

const PAGE_HEADERS = {
  'content-type': 'text/plain; charset=utf-8',
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  connection: 'close',
};

/**
 * Listens on 127.0.0.1 only. `answer(method, target)` gives `{ status, text }` for each request.
 * `close()` takes no more connections at once and gives an answer under way a second to arrive.
 */
export function openLoopback(port, answer) {
  return new Promise((open, failed) => {
    const server = createServer((req, res) => {
      const { status, text } = answer(req.method, req.url);
      res.writeHead(status, PAGE_HEADERS);
      res.end(text);
    });
    server.once('error', (error) =>
      failed(new SignInError(error.code === 'EADDRINUSE' ? 'port_in_use' : 'loopback_failed')),
    );
    server.listen({ host: '127.0.0.1', port }, () =>
      open({
        port: server.address().port,
        close: () =>
          new Promise((closed) => {
            // A browser keeps spare connections open that never carry a request.
            const spare = setTimeout(() => server.closeAllConnections(), 1000);
            server.close(() => {
              clearTimeout(spare);
              closed();
            });
          }),
      }),
    );
  });
}

// ---- one run ----

const clockOfMachine = {
  now: () => Date.now(),
  /** Calls `fn` once after `ms`; the answer stops it. */
  timer(ms, fn) {
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
  },
};

const isBlank = (value) => (value ?? '').trim() === '';

/** `fn` (synchronous) with `env` as the environment, which the server's code reads by itself. */
function withEnv(env, fn) {
  const own = process.env;
  if (env === own) return fn();
  process.env = env;
  try {
    return fn();
  } finally {
    process.env = own;
  }
}

/** The body of an answer, never more than `max` bytes. */
async function readBody(res, max) {
  const parts = [];
  let size = 0;
  for await (const part of res.body ?? []) {
    size += part.byteLength;
    if (size > max) stop('response_too_large');
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/**
 * The only way out: https, one of `origins`, no redirect, a time limit and a size limit. `side`
 * names who failed.
 */
function sender(deps, origins) {
  return async function send(side, url, init, limits, signal = deps.signal) {
    const { origin, protocol } = new URL(url);
    if (protocol !== 'https:' || !origins.has(origin)) stop('host_refused');
    const timeout = AbortSignal.timeout(limits.timeoutMs);
    try {
      const res = await deps.fetch(url, {
        ...init,
        redirect: 'error',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      const body = await readBody(res, limits.maxResponseBytes);
      return { status: res.status, headers: res.headers, body };
    } catch (error) {
      if (error instanceof SignInError) stop(`${side}_${error.code}`);
      if (signal?.aborted) stop('cancelled');
      // The text of the error may quote the request.
      return stop(timeout.aborted ? `${side}_timeout` : `${side}_unreachable`);
    }
  };
}

/** The admin site as a browser sees it: its cookies are kept here and nowhere else. */
function adminSession(origin, send) {
  const jar = new Map();
  const post = async (path, body, signal) => {
    const headers = { origin, 'content-type': 'application/json', accept: 'application/json' };
    if (jar.size > 0) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const init = { method: 'POST', headers, body: JSON.stringify(body) };
    const res = await send('admin', `${origin}/api${path}`, init, ADMIN_LIMITS, signal);
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const at = pair.indexOf('=');
      const name = pair.slice(0, at).trim();
      const value = pair.slice(at + 1).trim();
      if (value === '' || /;\s*max-age=0\s*(;|$)/i.test(line)) jar.delete(name);
      else jar.set(name, value);
    }
    let answer = null;
    try {
      answer = JSON.parse(res.body.toString('utf8'));
    } catch {
      // Not JSON: the status decides.
    }
    return { status: res.status, answer };
  };

  /** A step of the sign-in; `refused` is the code of an answer that says no to what was typed. */
  const step = async (path, body, refused) => {
    const { status, answer } = await post(`/auth${path}`, body);
    if (status === 200) return answer;
    if (status === 429) stop('admin_rate_limited');
    return stop([400, 401, 403].includes(status) ? refused : `admin_http_${status}`);
  };

  return {
    async signIn(ask) {
      const email = await ask('Your staff email address: ', false);
      await step(
        '/email-otp/send-verification-otp',
        { email, type: 'sign-in' },
        'email_code_refused',
      );
      const otp = await ask('The code from the email (not shown): ');
      const first = await step('/sign-in/email-otp', { email, otp }, 'email_code_refused');
      if (first?.twoFactorRedirect !== true) stop('authenticator_missing');
      const code = await ask('The code of your authenticator app (not shown): ');
      await step('/two-factor/verify-totp', { code }, 'authenticator_code_refused');
    },
    /** The output of a procedure of the admin API. */
    async call(procedure, input) {
      const path = `/rpc/${procedure.replaceAll('.', '/')}`;
      const { status, answer } = await post(path, { json: input });
      if (status === 200) return answer?.json;
      if (status === 401) stop('admin_unauthenticated');
      if (status === 403) stop('admin_forbidden');
      if (status === 429) stop('admin_rate_limited');
      const issues = answer?.json?.data?.issues;
      if (Array.isArray(issues) && issues.some((i) => i?.code === 'not_configured')) {
        stop('admin_not_configured');
      }
      return stop(`admin_http_${status}`);
    },
    /** Ends the session, if there is one; not stopped by the signal that stops the run. */
    async signOut() {
      if (jar.size === 0) return;
      const { status } = await post('/auth/sign-out', {}, null);
      if (status !== 200) stop('sign_out_failed');
    },
  };
}

/** What a run needs to know of the platform, before anything is sent. */
function planOf(args, lib, env) {
  const { platform } = args;
  const def = lib.getConnector(lib.ADS_PLATFORMS[platform].connector);
  const dialect = lib.oauthDialect(def.key);
  const host = LOOPBACK_HOST[platform];
  const paste = args.paste || host === undefined;
  const redirectUri =
    host === undefined
      ? withEnv(env, lib.oauthRedirectUri)
      : `http://${host}:${LOOPBACK_PORT}${LOOPBACK_PATH}`;
  const names = [
    def.oauth.clientIdEnv,
    def.oauth.clientSecretEnv,
    ...Object.values(dialect?.paramsFromEnv ?? {}),
    ...(host === undefined ? ['APP_DOMAIN'] : []),
  ];
  return {
    platform,
    def,
    dialect,
    paste,
    redirectUri,
    names,
    // Without a usable APP_DOMAIN there is no redirect address.
    missing: names.filter((name) => isBlank(env[name]) || (name === 'APP_DOMAIN' && !redirectUri)),
    byHand: paste && platform === TOKEN_BY_HAND,
  };
}

function printSteps(plan, origin, lib, out) {
  const { def, paste, byHand } = plan;
  const uri = plan.redirectUri ?? `https://app.<APP_DOMAIN>${lib.OAUTH_CALLBACK_PATH}`;
  const steps = [
    `sign in to ${origin}: email code, then authenticator code`,
    `print the address of the platform, at ${new URL(def.oauth.authorizeUrl).origin}`,
    paste
      ? 'ask for the address the browser ends on, in a prompt without echo'
      : `wait on 127.0.0.1:${LOOPBACK_PORT} for one callback, at most 10 minutes`,
    `exchange the code at ${new URL(def.oauth.tokenUrl).origin}`,
    'hand the credential to advertisingManagers.setCredential',
    `sign out of ${origin}`,
  ];
  out(`${plan.platform}: dry run, nothing is opened or sent`);
  steps.forEach((step, i) => {
    out(`  ${i + 1}. ${step}`);
  });
  if (byHand) out('  or, instead of 2 to 4: paste the token of our system user');
  out(`redirect address: ${uri}`);
  out(`scopes: ${def.oauth.scopes.join(' ') || "none, the platform's own settings name them"}`);
  out(`variables: ${plan.names.join(', ')}`);
}

/**
 * The code of an answer of the platform, or null when its state is not the one of this run. An
 * error the platform names, or an answer without a usable code, ends the run.
 */
function codeFrom(params, state, plan, lib) {
  const given = params.getAll('state');
  if (given.length !== 1 || !lib.isStateShape(given[0])) return null;
  const digest = (text) => Buffer.from(lib.stateHash(text), 'hex');
  if (!timingSafeEqual(digest(given[0]), digest(state))) return null;
  if (params.has('error')) stop(lib.vendorErrorCode(params.get('error')));
  const codes = params.getAll(plan.dialect?.codeParam ?? 'code');
  const [code = ''] = codes;
  if (codes.length !== 1 || code === '' || code.length > MAX_CODE_LENGTH || /\p{Cc}/u.test(code)) {
    stop('oauth_bad_code');
  }
  return code;
}

/** Opens the server, calls `ready`, and waits for the one callback with the right state. */
async function codeFromLoopback(state, plan, lib, deps, ready) {
  let settle;
  const outcome = new Promise((done, failed) => {
    settle = { done, failed };
  });
  // It may end while the server still opens or closes.
  outcome.catch(() => {});
  let over = false;
  const loopback = await deps.listen(LOOPBACK_PORT, (method, target = '') => {
    const at = target.indexOf('?');
    const path = at < 0 ? target : target.slice(0, at);
    if (method !== 'GET' || path !== LOOPBACK_PATH) return { status: 404, text: 'Not found.' };
    let code = null;
    try {
      const params = new URLSearchParams(at < 0 ? '' : target.slice(at + 1));
      code = over ? null : codeFrom(params, state, plan, lib);
      if (code === null) return { status: 400, text: 'This is not the sign-in we wait for.' };
      settle.done(code);
    } catch (error) {
      settle.failed(error);
    }
    over = true;
    return { status: 200, text: 'You can close this window and go back to the terminal.' };
  });
  const cancel = () => settle.failed(new SignInError('cancelled'));
  const stopTimer = deps.clock.timer(CALLBACK_WAIT_MS, () =>
    settle.failed(new SignInError('callback_timeout')),
  );
  deps.signal?.addEventListener('abort', cancel);
  if (deps.signal?.aborted) cancel();
  try {
    ready();
    return await outcome;
  } finally {
    stopTimer();
    deps.signal?.removeEventListener('abort', cancel);
    await loopback.close();
  }
}

/** The code in a pasted address, which must be the redirect address with the right state. */
function codeFromAddress(text, state, plan, lib) {
  const url = parseUrl(text) ?? stop('not_an_address');
  if (`${url.origin}${url.pathname}` !== plan.redirectUri) stop('wrong_address');
  return codeFrom(url.searchParams, state, plan, lib) ?? stop('wrong_state');
}

/** The long-lived credential of the exchange; every other kind of answer ends the run. */
async function exchange(code, verifier, plan, client, lib, send, clock) {
  const { def, platform } = plan;
  const { request, secrets, policy } = lib.tokenRequest(def, client, {
    type: 'authorization_code',
    code,
    verifier,
    redirectUri: plan.redirectUri,
  });
  const headers = Object.entries(request.headers).map(([name, value]) => [
    name,
    value.replace(
      /\{\{secret:(\w+)\}\}/g,
      (_, secret) => secrets[secret] ?? stop('secret_unknown'),
    ),
  ]);
  const init = { method: request.method, headers: Object.fromEntries(headers), body: request.body };
  const res = await send('vendor', request.url, init, policy);
  const answer = lib.readTokenAnswer(
    res,
    new Date(clock.now()),
    def.oauth.scopes,
    lib.oauthDialect(def.key),
  );
  if (!answer.ok) {
    stop(answer.code, answer.vendorCode && `number ${answer.vendorCode} of the platform`);
  }
  const { accessToken, refreshToken, expiresAt, scopes } = answer.tokens;
  if (platform === SCOPES_BY_CHOICE && !def.oauth.scopes.every((s) => scopes.includes(s))) {
    stop('scope_missing');
  }
  if (!ENDLESS.has(platform)) return refreshToken ?? stop('no_refresh_token');
  if (expiresAt !== null) stop('token_has_end');
  return accessToken;
}

/** The sign-in at the platform: its credential. */
async function credentialOf(plan, lib, deps, ask, send) {
  const { def, byHand } = plan;
  const question = byHand
    ? 'Paste the address the browser ended on, or the token of our system user (not shown): '
    : 'Paste the address the browser ended on (not shown): ';
  // A bearer token of RFC 6750: an address, or half of one, is none.
  const takeToken = (text) => (/^[\w\-.~+/]+=*$/.test(text) ? text : stop('bad_token'));
  if (plan.missing.length > 0) {
    // Only Meta comes here: a token made by hand needs nothing of our app.
    deps.out(`no sign-in address, not set here: ${plan.missing.join(', ')}`);
    const text = await ask('Paste the token of our system user (not shown): ');
    return parseUrl(text) ? stop('bad_token') : takeToken(text);
  }
  const client = withEnv(deps.env, () => lib.oauthClient(def));
  const state = lib.newState();
  const verifier = lib.newVerifier();
  const address = withEnv(deps.env, () =>
    lib.authorizeUrl(def, {
      clientId: client.id,
      redirectUri: plan.redirectUri,
      state,
      challenge: lib.challengeOf(verifier),
    }),
  );
  const show = () => deps.out(`Open this address in your browser and sign in:\n${address}`);
  let code;
  if (plan.paste) {
    show();
    const text = await ask(question);
    if (byHand && !parseUrl(text)) return takeToken(text);
    code = codeFromAddress(text, state, plan, lib);
  } else {
    code = await codeFromLoopback(state, plan, lib, deps, show);
  }
  return exchange(code, verifier, plan, client, lib, send, deps.clock);
}

/** Everything between the arguments and the last line; throws a `SignInError`. */
async function run(args, deps) {
  const lib = await load();
  const {
    platform: name,
    externalId: account,
    billingId: payer,
  } = lib.advertisingManagerCredentialInputSchema.shape;
  const known = name.safeParse(args.platform).success;
  if (!known || !account.safeParse(args.externalId).success) stop('arguments');
  if (!payer.safeParse(args.billingId).success) stop('arguments');
  const origin = adminOrigin(args.admin);
  const plan = planOf(args, lib, deps.env);
  if (args.dryRun) return printSteps(plan, origin, lib, deps.out);
  if (plan.missing.length > 0 && !plan.byHand) {
    stop('not_configured', `not set here: ${plan.missing.join(', ')}`);
  }

  const send = sender(deps, new Set([origin, new URL(plan.def.oauth.tokenUrl).origin]));
  const ask = async (question, hidden = true) => {
    const text = await deps.prompt(question, { hidden, signal: deps.signal });
    return text === '' ? stop('cancelled', 'nothing was typed') : text;
  };
  const admin = adminSession(origin, send);
  try {
    await admin.signIn(ask);
    const me = await admin.call('staff.me');
    if (!me?.permissions?.includes('advertising.money')) stop('no_permission');
    const refreshToken = await credentialOf(plan, lib, deps, ask, send);
    const { externalId, billingId } = args;
    const input = { platform: plan.platform, externalId, billingId, refreshToken };
    if (!lib.advertisingManagerCredentialInputSchema.safeParse(input).success) stop('bad_token');
    const answer = await admin.call('advertisingManagers.setCredential', input);
    if (answer?.ok !== true) stop('admin_bad_answer');
    deps.out('stored');
  } finally {
    // Told beside the outcome above, which it must not replace.
    await admin.signOut().catch(() => {
      deps.failedAfter = true;
      deps.err(lineOf(new SignInError('sign_out_failed')));
    });
  }
}

const lineOf = (error) => {
  // An error that is not ours may quote a value: only that it happened is said.
  const { code, detail } = error instanceof SignInError ? error : new SignInError('unexpected');
  return `manager-sign-in: ${code}${detail ? `: ${detail}` : ''}`;
};

/**
 * Runs the tool and answers its exit code. `given` replaces parts of the machine in tests:
 * `fetch`, `prompt(question, { hidden, signal })`, `out` and `err` (a line each), `clock`, `env`,
 * `listen` (the opener of the loopback server) and `signal`, which stops the run and lets it sign
 * out.
 */
export async function main(argv, given = {}) {
  const deps = {
    fetch: (url, init) => fetch(url, init),
    prompt: terminalPrompt(process.stdin, process.stderr),
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
    clock: clockOfMachine,
    env: process.env,
    listen: openLoopback,
    signal: undefined,
    ...given,
    failedAfter: false,
  };
  try {
    const args = readArgs(argv);
    if (args.help) deps.out(USAGE);
    else await run(args, deps);
    return deps.failedAfter ? 1 : 0;
  } catch (error) {
    deps.err(lineOf(error));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  // tsx would keep its compiled files in the temporary folder.
  process.env.TSX_DISABLE_CACHE = '1';
  process.exitCode = await main(process.argv.slice(2), { signal: stopSignal(process) });
}
