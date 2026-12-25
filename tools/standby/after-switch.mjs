// Stage `after` of the switch-over (docs/design/part-31.md 2.7, stage 8): the commands that rebuild
// disposable state once the hosting points at the standby. STANDBY_AFTER_SWITCH lists them, comma
// separated (default `jobs:rebuild,jobs:rebuild --staff,feed:reset -- --all`: the pointers of the
// tenants' jobs as erp_client, those of the staff jobs as erp_admin with the target admin's
// variables, the epochs of the change feed); each entry is a package script and its
// arguments, run as `pnpm <script> <args>` without a shell in the repository, and only when its
// package.json has the script (`jobs:rebuild` is part 2's, `feed:reset` part 6's), so the list works
// before and after those tracks merge. They run with the new database settings: every variable of
// every target as `<TARGET>_<VARIABLE>` (`CLIENT_PLATFORM_DATABASE_URL`, the role's own form that
// `loadDbEnv` prefers) and the plain `<VARIABLE>` from the first target that lists it, and the
// migrator's variables of the databases that are primaries now: `feed:reset` writes as erp_migrator,
// and the operator's own `MIGRATOR_*` still name the old primary. A command that fails stops the
// stage; `--resume` runs the stage again.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runCommand } from './hosting.mjs';
import { StandbyError } from './secrets.mjs';

export const DEFAULT_AFTER_SWITCH = 'jobs:rebuild,jobs:rebuild --staff,feed:reset -- --all';

const SCRIPT = /^[a-z0-9][a-z0-9:._-]*$/i;

/** The commands of `text` (STANDBY_AFTER_SWITCH; empty is the default): `[{ entry, script, args }]`. */
export function parseAfterSwitch(text) {
  const raw = typeof text === 'string' && text.trim() !== '' ? text : DEFAULT_AFTER_SWITCH;
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [script, ...args] = entry.split(/\s+/);
      if (!SCRIPT.test(script)) {
        throw new StandbyError(
          'AFTER',
          'STANDBY_AFTER_SWITCH has an entry that is not a package script name',
        );
      }
      return { entry, script, args };
    });
}

/**
 * The environment of the after-commands: `env` with the migrator's variables of the new primaries
 * (`migratorEnv`) and the new values of the targets.
 */
export function afterEnv(prepared, env = process.env, migratorEnv = {}) {
  const out = { ...env, ...migratorEnv };
  const plain = new Set();
  for (const target of prepared) {
    const prefix = target.name.toUpperCase().replaceAll('-', '_');
    for (const [name, value] of Object.entries(target.variables)) {
      out[`${prefix}_${name}`] = value;
      if (!plain.has(name)) {
        out[name] = value;
        plain.add(name);
      }
    }
  }
  return out;
}

/** The scripts of `root`/package.json. */
function scriptsOf(root) {
  const file = join(root, 'package.json');
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, 'utf8')).scripts ?? {};
  } catch {
    throw new StandbyError('AFTER', `${file} cannot be read as JSON`);
  }
}

/**
 * Stage `after`: each command of STANDBY_AFTER_SWITCH in order. `options`: `env`, `migratorEnv` (see
 * `afterEnv`), `root` (whose package.json and folder), `run` (`runCommand`), `log`. Returns the outcome by entry: `ran` or
 * `skipped` (no such script); throws a StandbyError at the first failing command.
 */
export async function afterStage(
  prepared,
  { env = process.env, migratorEnv, root, run = runCommand, log },
) {
  const commands = parseAfterSwitch(env.STANDBY_AFTER_SWITCH);
  const scripts = scriptsOf(root);
  const commandEnv = afterEnv(prepared, env, migratorEnv);
  const result = {};
  for (const { entry, script, args } of commands) {
    if (typeof scripts[script] !== 'string') {
      result[entry] = { result: 'skipped', reason: `package.json has no script ${script}` };
      log(`after: ${entry} skipped (package.json has no script ${script})`);
      continue;
    }
    log(`after: $ pnpm ${entry}`);
    const started = Date.now();
    const code = await run('pnpm', [script, ...args], {
      cwd: root,
      env: commandEnv,
      log: (line) => log(`after: ${line}`),
    });
    if (code !== 0) {
      throw new StandbyError('AFTER', `pnpm ${entry} exited with ${code}`);
    }
    result[entry] = { result: 'ran', seconds: Math.round((Date.now() - started) / 100) / 10 };
  }
  return result;
}
