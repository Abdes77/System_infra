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
// and the operator's own `MIGRATOR_*` still name the old primary. The addresses of `erp_ops` go along
// under their own names, as the host of `admin` gets them (`opsVariables`, hosting.mjs): where
// `erp_ops` holds the staff rights, `jobs:rebuild --staff` opens the tenant databases with them alone.
// Those of the operator's shell, which still name the old primary, reach no command. APP_REGION is the `region` of the
// first target, not what the operator's shell says: `jobs:rebuild` visits the tenants of that region
// only. A command that fails stops the stage; `--resume` runs the stage again.
// When a target of another region was switched (`client-na`, part 31 2.20), `jobs:rebuild` runs once
// more for that region, last, with that target's platform database, no tenant database URL (its
// databases come from the registry) and no address of `erp_ops`; `jobs:rebuild --staff` runs once, for it walks every region.
// The extra run never stops the stage, and ends after `waits.regionRebuildMs`: its job pointers live
// in databases this switch did not move, so a failure is a line of the report with the command to
// run by hand. For the same reason `jobs:rebuild --staff` goes on past a database another region
// serves that fails and then exits with `REGION_LEFT_OUT`: such a line too, and the stage goes on.
// Any other code of it, a failure of the EU's own part first of all, stops the stage.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_HOSTING_WAITS,
  OPS_URL,
  runCommand,
  switchVariable,
  TIMED_OUT,
} from './hosting.mjs';
import { StandbyError } from './secrets.mjs';

export const DEFAULT_AFTER_SWITCH = 'jobs:rebuild,jobs:rebuild --staff,feed:reset -- --all';

const REBUILD = 'jobs:rebuild';
const STAFF = '--staff';
/** `REGION_LEFT_OUT` of tools/jobs/rebuild.ts: all done but the failing databases of other regions. */
export const REGION_LEFT_OUT = 75;
/** The tenant database URLs `loadDbEnv('client')` reads. */
const TENANT_URL = /^(?:CLIENT_)?TENANT_DATABASE_URL(?:_[A-Z0-9_]+)?$/;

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

/** `env` without any address of erp_ops, also those of a target or of the switch's new values. */
function withoutOps(env) {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !OPS_URL.test(name)));
}

/** Whether `name` is an address of erp_ops as its host names it. */
const isOps = (name) => name.startsWith('OPS_') && OPS_URL.test(name);

/** The address variables of erp_ops `env` holds, as their host names them. */
const opsNames = (env) => Object.keys(env).filter(isOps).sort();

/**
 * The environment of the after-commands: `env` without its addresses of erp_ops, with the migrator's variables of the new primaries
 * (`migratorEnv`), the new values of the targets (those of erp_ops under their own names) and, when the first target names a region, that
 * region as APP_REGION.
 */
export function afterEnv(prepared, env = process.env, migratorEnv = {}) {
  const out = { ...withoutOps(env), ...migratorEnv };
  if (prepared[0]?.region) out.APP_REGION = prepared[0].region;
  const plain = new Set();
  for (const target of prepared) {
    const prefix = target.name.toUpperCase().replaceAll('-', '_');
    for (const [name, value] of Object.entries(target.variables)) {
      if (isOps(name)) {
        out[name] = value;
        continue;
      }
      out[`${prefix}_${name}`] = value;
      if (!plain.has(name)) {
        out[name] = value;
        plain.add(name);
      }
    }
  }
  return out;
}

/**
 * The first switched target of every region but the first target's, by region: those `jobs:rebuild`
 * runs for once more.
 */
function otherRegions(prepared) {
  const out = new Map();
  for (const target of prepared) {
    const { region, variables } = target;
    if (!region || region === prepared[0].region || !variables.PLATFORM_DATABASE_URL) continue;
    if (!out.has(region)) out.set(region, target);
  }
  return out;
}

/**
 * The environment of `jobs:rebuild` for the region of `target`: `base` (`afterEnv`) with its region
 * and platform database, also under the client's own name, which `loadDbEnv` prefers, and without
 * the tenant databases of the first target and the addresses of erp_ops.
 */
function regionEnv(target, base) {
  const out = Object.fromEntries(
    Object.entries(withoutOps(base)).filter(([name]) => !TENANT_URL.test(name)),
  );
  out.APP_REGION = target.region;
  out.PLATFORM_DATABASE_URL = target.variables.PLATFORM_DATABASE_URL;
  out.CLIENT_PLATFORM_DATABASE_URL = target.variables.PLATFORM_DATABASE_URL;
  return out;
}

/**
 * The same run by hand, for the operator's shell `env`, without any tenant database URL it holds (the
 * `_<ID>` forms too) nor an address of erp_ops; it names variables, never a value.
 */
function byHand(target, env) {
  const held = Object.keys(env).filter((name) => TENANT_URL.test(name));
  const names = new Set([
    'TENANT_DATABASE_URL',
    'CLIENT_TENANT_DATABASE_URL',
    ...held.sort(),
    ...opsNames(env),
  ]);
  const unset = [...names].map((name) => `-u ${name}`).join(' ');
  return (
    `env ${unset} APP_REGION=${target.region} ` +
    `CLIENT_PLATFORM_DATABASE_URL="$${switchVariable(target.name, 'PLATFORM_DATABASE_URL')}" pnpm ${REBUILD}`
  );
}

/** The names of the new values of the target `admin`. */
const adminNames = (prepared) =>
  Object.keys(prepared.find((target) => target.name === 'admin')?.variables ?? {});

/**
 * The staff run by hand, for the operator's shell `env`: with the new values of the target `admin`,
 * without an address of erp_ops the shell holds and the switch gave no new value for; it names
 * variables, never a value.
 */
function staffByHand(prepared, env) {
  const names = adminNames(prepared);
  const unset = opsNames(env).filter((name) => !names.includes(name));
  const words = [
    ...unset.map((name) => `-u ${name}`),
    ...names.map(
      (name) => `${isOps(name) ? '' : 'ADMIN_'}${name}="$${switchVariable('admin', name)}"`,
    ),
  ];
  return [...(words.length > 0 ? ['env', ...words] : []), 'pnpm', REBUILD, STAFF].join(' ');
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
 * `afterEnv`), `root` (whose package.json and folder), `run` (`runCommand`), `log`, `waits`
 * (`regionRebuildMs`). Returns the outcome by entry: `ran` or `skipped` (no such script); throws a
 * StandbyError at the first failing command. The extra `jobs:rebuild` of a region is the entry
 * `jobs:rebuild (<region>)`, and `failed` with the command to run by hand when it fails; so is
 * `jobs:rebuild --staff` when it left out a database of another region (`REGION_LEFT_OUT`).
 */
export async function afterStage(
  prepared,
  { env = process.env, migratorEnv, root, run = runCommand, log, waits = {} },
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
    if (code === REGION_LEFT_OUT && script === REBUILD && args.includes(STAFF)) {
      result[entry] = {
        result: 'failed',
        reason: 'a database another region serves did not answer',
        byHand: staffByHand(prepared, env),
      };
      continue;
    }
    if (code !== 0) {
      const staff = script === REBUILD && args.includes(STAFF);
      const hint =
        staff && !adminNames(prepared).some(isOps)
          ? ' (it got no address of erp_ops, which it needs where erp_ops holds the staff rights: set the SWITCH_ADMIN_OPS_ values, then resume)'
          : '';
      throw new StandbyError('AFTER', `pnpm ${entry} exited with ${code}${hint}`);
    }
    result[entry] = { result: 'ran', seconds: Math.round((Date.now() - started) / 100) / 10 };
  }
  if (typeof scripts[REBUILD] !== 'string') return result;
  const { regionRebuildMs } = { ...DEFAULT_HOSTING_WAITS, ...waits };
  for (const [region, target] of otherRegions(prepared)) {
    log(`after: $ APP_REGION=${region} pnpm ${REBUILD}`);
    const started = Date.now();
    const code = await run('pnpm', [REBUILD], {
      cwd: root,
      env: regionEnv(target, commandEnv),
      log: (line) => log(`after: ${line}`),
      timeoutMs: regionRebuildMs,
    });
    result[`${REBUILD} (${region})`] =
      code === 0
        ? { result: 'ran', seconds: Math.round((Date.now() - started) / 100) / 10 }
        : {
            result: 'failed',
            reason:
              code === TIMED_OUT
                ? `not finished within ${regionRebuildMs / 1000} s`
                : `exit code ${code}`,
            byHand: byHand(target, env),
          };
  }
  return result;
}
