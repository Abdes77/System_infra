// The local stand-in of the script sandbox (design part 19, 2.8 and 4.1). A deployment is a
// folder `<dir>/<name>/` holding the runtime files `core.mjs` and `node.mjs` and the compiled
// `script.mjs`; a run is a separate Node process started in that folder with Node's permission
// model (read access to that folder only, no write, no child processes), a 128 MB heap, an empty
// environment, a wall-clock kill and a cap on what is read from its output.
//
// It is NOT a security boundary (a script can still open sockets) and is for development and
// tests only: `sandboxFromEnv` refuses it outside APP_ENV development or test, and the main
// entry of `@erp/script-sandbox` does not export it (`@erp/script-sandbox/testing` does).
import { spawn } from 'node:child_process';
import { mkdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Json } from '@erp/script-sdk';
import { runtimeFiles } from '@erp/script-sdk/runtime';
import { boundedResult, type RunClaim } from './claims.ts';
import type { RunRequest, RunResult, ScriptSandbox } from './types.ts';

/** A deployment name as `deploymentName` makes it; nothing else can name a folder under `dir`. */
const NAME = /^erp-s-[0-9a-f]{32}$/;
/** What is read of the child's standard output, the same cap as the Cloudflare adapter's. */
export const LOCAL_OUTPUT_CAP = 1_153_434;
/** The heap of a run (FIXED_LIMITS.memoryMb). */
const HEAP_MB = 128;
/** How much of the child's standard error is kept for a crash message. */
const STDERR_TAIL = 400;
const FILES = ['core.mjs', 'node.mjs', 'script.mjs'] as const;
const ANSWER_STATUSES = new Set(['ok', 'error', 'limit']);

export interface LocalSandboxOptions {
  /** The folder that holds one sub-folder per deployment. */
  dir: string;
  /** Extra Node flags for the child (tests only), placed before `node.mjs`. */
  nodeFlags?: string[];
}

function checkName(name: unknown): string {
  if (typeof name !== 'string' || !NAME.test(name)) {
    throw new TypeError('a deployment name is "erp-s-" and 32 lower-case hex digits');
  }
  return name;
}

/** `--permission` where the running Node knows it, else Node 20's `--experimental-permission`. */
function permissionFlag(): string {
  return process.allowedNodeEnvironmentFlags.has('--permission')
    ? '--permission'
    : '--experimental-permission';
}

async function readText(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The last line of the output, parsed as the runtime's answer; undefined when it is not one. */
function parseAnswer(stdout: string): Record<string, unknown> | undefined {
  const text = stdout.endsWith('\n') ? stdout.slice(0, -1) : stdout;
  const line = text.slice(text.lastIndexOf('\n') + 1);
  if (line === '') return undefined;
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (!isPlainObject(value) || typeof value.status !== 'string') return undefined;
  if (!ANSWER_STATUSES.has(value.status)) return undefined;
  return value;
}

/** The answer as a RunResult within the run's limits; `cpuMs` is not measured locally. */
function resultOf(
  answer: Record<string, unknown>,
  limits: RunRequest['limits'],
  wallMs: number,
): RunResult {
  const { status, output, logs, calls, errorCode, errorMessage } = answer;
  const claim: RunClaim = {
    status: status as RunResult['status'],
    logs: Array.isArray(logs) ? logs.filter((l): l is string => typeof l === 'string') : [],
    calls: typeof calls === 'number' && Number.isInteger(calls) && calls >= 0 ? calls : 0,
    errorCode: typeof errorCode === 'string' ? errorCode : undefined,
    errorMessage: typeof errorMessage === 'string' ? errorMessage : undefined,
  };
  if (output !== undefined) claim.output = output as Json;
  return boundedResult(claim, limits, { cpuMs: null, wallMs });
}

function failure(
  status: RunResult['status'],
  wallMs: number,
  errorCode: string | undefined,
  errorMessage: string,
): RunResult {
  const result: RunResult = { status, logs: [], calls: 0, cpuMs: null, wallMs, errorMessage };
  if (errorCode !== undefined) result.errorCode = errorCode;
  return result;
}

export function createLocalSandbox(opts: LocalSandboxOptions): ScriptSandbox {
  if (!opts || typeof opts.dir !== 'string' || opts.dir.trim() === '') {
    throw new TypeError('createLocalSandbox needs a dir');
  }
  const root = resolve(opts.dir);
  const nodeFlags = [...(opts.nodeFlags ?? [])];
  if (nodeFlags.some((f) => typeof f !== 'string')) {
    throw new TypeError('nodeFlags are strings');
  }

  async function deploy(name: string, js: string): Promise<void> {
    const folder = join(root, checkName(name));
    if (typeof js !== 'string') throw new TypeError('the script code is a string');
    const runtime = runtimeFiles();
    const contents: Record<(typeof FILES)[number], string> = {
      'core.mjs': runtime['core.mjs'],
      'node.mjs': runtime['node.mjs'],
      'script.mjs': js,
    };
    await mkdir(folder, { recursive: true });
    for (const file of FILES) {
      const path = join(folder, file);
      // Idempotent: a file that already holds this content is not written again.
      if ((await readText(path)) !== contents[file]) await writeFile(path, contents[file]);
    }
  }

  async function remove(name: string): Promise<void> {
    await rm(join(root, checkName(name)), { recursive: true, force: true });
  }

  async function run(req: RunRequest): Promise<RunResult> {
    const name = checkName(req?.name);
    const folder = join(root, name);
    const present = await Promise.all(FILES.map((f) => isFile(join(folder, f))));
    if (present.includes(false)) {
      return failure('error', 0, 'script_missing', `no deployment named ${name}`);
    }
    // The permission model compares real paths; a folder behind a link is named as it really is.
    const real = await realpath(folder);
    const wallLimit = req.limits.wallMs;
    const body = JSON.stringify({
      input: req.input,
      token: req.token,
      apiBase: req.apiBase,
      limits: req.limits,
      run: req.run,
    });

    return new Promise<RunResult>((done) => {
      const started = performance.now();
      const elapsed = () => Math.round(performance.now() - started);
      let killedFor: 'timeout' | 'output' | undefined;
      let settled = false;
      const out: Buffer[] = [];
      let outBytes = 0;
      let errTail = '';

      // An empty environment: database URLs and keys of the platform never reach a script.
      const child = spawn(
        process.execPath,
        [
          permissionFlag(),
          `--allow-fs-read=${real}`,
          `--max-old-space-size=${HEAP_MB}`,
          ...nodeFlags,
          'node.mjs',
        ],
        { cwd: real, env: {}, stdio: 'pipe' },
      );

      const kill = (reason: 'timeout' | 'output') => {
        if (killedFor !== undefined) return;
        killedFor = reason;
        child.kill('SIGKILL');
      };
      const finish = (result: RunResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        done(result);
      };

      const timer = setTimeout(() => kill('timeout'), wallLimit);

      child.stdout.on('data', (chunk: Buffer) => {
        if (killedFor !== undefined) return;
        outBytes += chunk.length;
        if (outBytes > LOCAL_OUTPUT_CAP) {
          out.length = 0;
          kill('output');
          return;
        }
        out.push(chunk);
      });
      // Standard error is drained (a full pipe would stall the child); only a short tail is kept.
      child.stderr.on('data', (chunk: Buffer) => {
        errTail = (errTail + chunk.toString('utf8')).slice(-STDERR_TAIL);
      });
      child.stdin.on('error', () => {});
      child.stdin.end(body);

      child.on('error', (err) => {
        child.kill('SIGKILL');
        finish(failure('error', elapsed(), 'crashed', `the run could not start: ${err.message}`));
      });

      child.on('close', (code, signal) => {
        const wallMs = elapsed();
        if (killedFor === 'timeout') {
          finish(failure('timeout', wallMs, undefined, `the run took more than ${wallLimit} ms`));
          return;
        }
        if (killedFor === 'output') {
          finish(
            failure(
              'limit',
              wallMs,
              'output_too_large',
              `the run wrote more than ${LOCAL_OUTPUT_CAP} bytes`,
            ),
          );
          return;
        }
        const answer = parseAnswer(Buffer.concat(out).toString('utf8'));
        if (answer) {
          finish(resultOf(answer, req.limits, wallMs));
          return;
        }
        if (signal === 'SIGABRT' && code === null) {
          finish(failure('limit', wallMs, 'limit_memory', `the run used more than ${HEAP_MB} MB`));
          return;
        }
        const tail = errTail.trim();
        finish(
          failure(
            'error',
            wallMs,
            'crashed',
            `the run ended without an answer (${signal ?? `exit code ${code}`})${tail ? `: ${tail}` : ''}`,
          ),
        );
      });
    });
  }

  return { kind: 'local', deploy, run, remove };
}
