// `sandboxFromEnv` (design part 19, 2.4 and 2.8): picks the sandbox from SCRIPT_SANDBOX.
import { resolve } from 'node:path';
import { createCloudflareSandbox } from './cloudflare.ts';
import { createLocalSandbox } from './local.ts';
import { SandboxUnavailableError, type ScriptSandbox, ScriptSandboxConfigError } from './types.ts';

type Env = Record<string, string | undefined>;

function createUnavailableSandbox(): ScriptSandbox {
  const fail = (): Promise<never> => Promise.reject(new SandboxUnavailableError());
  return { kind: 'unavailable', deploy: fail, run: fail, remove: fail };
}

const norm = (value: string | undefined): string => (value ?? '').trim().toLowerCase();

/**
 * The local stand-in is not a security boundary (design 2.8): it is built only when APP_ENV is
 * `development` or `test` and VERCEL_ENV is unset, blank or `development` (the rule of
 * STRIPE_MOCK_URL; a staging or preview deployment is refused too). Anything else throws.
 */
function createLocalFromEnv(env: Env): ScriptSandbox {
  const appEnv = norm(env.APP_ENV);
  const vercelEnv = norm(env.VERCEL_ENV);
  if (
    (appEnv !== 'development' && appEnv !== 'test') ||
    (vercelEnv !== '' && vercelEnv !== 'development')
  ) {
    throw new ScriptSandboxConfigError(
      'SCRIPT_SANDBOX=local is the development stand-in and runs only with APP_ENV development or test outside a Vercel deployment',
    );
  }
  const dir = (env.SCRIPT_SANDBOX_DIR ?? '').trim() || '.tmp/script-sandbox';
  return createLocalSandbox({ dir: resolve(process.cwd(), dir) });
}

/** One entry per known kind. `cloudflare` checks its variables at the first use, not here. */
const FACTORIES: Record<string, (env: Env) => ScriptSandbox> = {
  local: createLocalFromEnv,
  cloudflare: (env) => createCloudflareSandbox(env),
};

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
