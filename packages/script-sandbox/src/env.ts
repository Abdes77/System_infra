// `sandboxFromEnv` (design part 19, 2.4): picks the sandbox from SCRIPT_SANDBOX.
import { SandboxUnavailableError, type ScriptSandbox, ScriptSandboxConfigError } from './types.ts';

type Env = Record<string, string | undefined>;

function createUnavailableSandbox(): ScriptSandbox {
  const fail = (): Promise<never> => Promise.reject(new SandboxUnavailableError());
  return { kind: 'unavailable', deploy: fail, run: fail, remove: fail };
}

/** One entry per known kind; T19AS06 adds `local`, T19AS07 adds `cloudflare`. */
const FACTORIES: Record<string, (env: Env) => ScriptSandbox> = {};

let cached: ScriptSandbox | undefined;

export function sandboxFromEnv(env?: Env): ScriptSandbox {
  if (env === undefined && cached) return cached;
  const source = env ?? process.env;
  const kind = (source.SCRIPT_SANDBOX ?? '').trim().toLowerCase();
  let sandbox: ScriptSandbox;
  if (kind === '') {
    sandbox = createUnavailableSandbox();
  } else {
    const factory = Object.hasOwn(FACTORIES, kind) ? FACTORIES[kind] : undefined;
    if (!factory) {
      throw new ScriptSandboxConfigError(`SCRIPT_SANDBOX has an unknown value: "${kind}"`);
    }
    sandbox = factory(source);
  }
  if (env === undefined) cached = sandbox;
  return sandbox;
}
