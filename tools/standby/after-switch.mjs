// Stage `after` of the switch-over (docs/design/part-31.md 2.7, stage 8): the commands that rebuild
// disposable state once the hosting points at the standby. STANDBY_AFTER_SWITCH lists them, comma
// separated (default `jobs:rebuild,jobs:rebuild --staff,feed:reset -- --all`: the pointers of the
// tenants' jobs as erp_client, those of the staff jobs as erp_admin with the target admin's
// variables, the epochs of the change feed); each entry is a package script and its
// arguments, run as `pnpm <script> <args>` without a shell in the repository, and only when its
// package.json has the script (`jobs:rebuild` is part 2's, `feed:reset` part 6's), so the list works
// before and after those tracks merge. They run with the new database settings: every variable of
// every target as `<TARGET>_<VARIABLE>` (`CLIENT_PLATFORM_DATABASE_URL`, the role's own form that
// `loadDbEnv` prefers) and the plain `<VARIABLE>` from the first target that lists it (one the switch
// clears comes empty, which counts as unset: the operator's own may name the old copy), and the
// migrator's variables of the databases that are primaries now: `feed:reset` writes as erp_migrator,
// and the operator's own `MIGRATOR_*` still name the old primary. APP_REGION is the `region` of the
// first target, not what the operator's shell says: `jobs:rebuild` visits the tenants of that region
// only. A command that fails stops the stage; `--resume` runs the stage again.
// When a target of another region was switched (`client-na`, part 31 2.20), `jobs:rebuild` runs once
// more for that region, last, with that target's platform database and no tenant database URL (its
// databases come from the registry); `jobs:rebuild --staff` runs once, for it walks every region.
// The extra run never stops the stage, and ends after `waits.regionRebuildMs`: its job pointers live
// in databases this switch did not move, so a failure is a line of the report with the command to
// run by hand. A switch over the registry gives its `regions` too, those whose databases it moved: a
// region without a target gets the same extra run, on the platform database the commands have; and when
// it moved none of the first target's region (or there is no target), the listed `jobs:rebuild` itself is
// that of its first region. For the same reason `jobs:rebuild --staff` goes on past a database another region
// serves that fails and then exits with `REGION_LEFT_OUT`: such a line too, and the stage goes on.
// Any other code of it, a failure of the EU's own part first of all, stops the stage.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTROL_PLANE_REGION } from '../../packages/db/src/regions.ts';
import {
  DEFAULT_HOSTING_WAITS,
  emptied,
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

/**
 * The environment of the after-commands: `env` with the migrator's variables of the new primaries
 * (`migratorEnv`), the new values of the targets, empty the variables they lost and, when the first
 * target names a region, that region as APP_REGION; without a target of a run with `regions`, the
 * control plane's.
 */
export function afterEnv(prepared, env = process.env, migratorEnv = {}, regions = undefined) {
  const out = { ...env, ...migratorEnv };
  if (prepared[0]?.region) out.APP_REGION = prepared[0].region;
  // The databases the operator's environment names are the control plane's.
  else if (regions !== undefined) out.APP_REGION = CONTROL_PLANE_REGION;
  const plain = new Set();
  for (const target of prepared) {
    const prefix = target.name.toUpperCase().replaceAll('-', '_');
    for (const [name, value] of Object.entries({ ...target.variables, ...emptied(target) })) {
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
 * What `jobs:rebuild` runs for beside the region `own`, by region: the first switched target of each
 * other region, and for each of `regions` without one `{ region, variables: {} }`.
 */
function otherRegions(prepared, own, regions = []) {
  const out = new Map();
  for (const target of prepared) {
    const { region, variables } = target;
    if (!region || region === own || !variables.PLATFORM_DATABASE_URL) continue;
    if (!out.has(region)) out.set(region, target);
  }
  for (const region of regions) {
    if (region !== own && !out.has(region)) out.set(region, { region, variables: {} });
  }
  return out;
}

/**
 * The environment of `jobs:rebuild` for the region of `target`: `base` (`afterEnv`) with its region
 * and platform database, also under the client's own name, which `loadDbEnv` prefers, and without
 * the tenant databases of the first target. Without a platform database of its own it keeps that of
 * `base`: there is one for every region.
 */
function regionEnv(target, base) {
  const out = Object.fromEntries(Object.entries(base).filter(([name]) => !TENANT_URL.test(name)));
  out.APP_REGION = target.region;
  const url = target.variables.PLATFORM_DATABASE_URL;
  if (url) Object.assign(out, { PLATFORM_DATABASE_URL: url, CLIENT_PLATFORM_DATABASE_URL: url });
  return out;
}

/**
 * The same run by hand, for the operator's shell `env`, without any tenant database URL it holds (the
 * `_<ID>` forms too); it names variables, never a value.
 */
function byHand(target, env, prepared) {
  const held = Object.keys(env).filter((name) => TENANT_URL.test(name));
  const names = new Set(['TENANT_DATABASE_URL', 'CLIENT_TENANT_DATABASE_URL', ...held.sort()]);
  const unset = [...names].map((name) => `-u ${name}`).join(' ');
  const from = [target, ...prepared].find((t) => t.variables.PLATFORM_DATABASE_URL);
  const platform = from
    ? `CLIENT_PLATFORM_DATABASE_URL="$${switchVariable(from.name, 'PLATFORM_DATABASE_URL')}" `
    : '';
  return `env ${unset} APP_REGION=${target.region} ${platform}pnpm ${REBUILD}`;
}

/** The staff run by hand, with the new values of the target `admin`; it names variables, never a value. */
function staffByHand(prepared) {
  const names = Object.keys(prepared.find((target) => target.name === 'admin')?.variables ?? {});
  const set = names.map((name) => `ADMIN_${name}="$${switchVariable('admin', name)}"`);
  return [...(set.length > 0 ? ['env', ...set] : []), 'pnpm', REBUILD, STAFF].join(' ');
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
 * (`regionRebuildMs`), `regions` (of a run over the registry: those whose databases it moved).
 * Returns the outcome by entry: `ran` or `skipped` (no such script); throws a
 * StandbyError at the first failing command. The extra `jobs:rebuild` of a region is the entry
 * `jobs:rebuild (<region>)`, and `failed` with the command to run by hand when it fails; so is
 * `jobs:rebuild --staff` when it left out a database of another region (`REGION_LEFT_OUT`).
 */
export async function afterStage(
  prepared,
  { env = process.env, migratorEnv, root, run = runCommand, log, waits = {}, regions },
) {
  const commands = parseAfterSwitch(env.STANDBY_AFTER_SWITCH);
  const scripts = scriptsOf(root);
  const commandEnv = afterEnv(prepared, env, migratorEnv, regions);
  // The region of the listed `jobs:rebuild`: the first target's, unless this run moved nothing there.
  const own =
    regions?.length > 0 && !regions.includes(commandEnv.APP_REGION)
      ? regions[0]
      : commandEnv.APP_REGION;
  const ownEnv =
    own === commandEnv.APP_REGION
      ? commandEnv
      : regionEnv(
          prepared.find((t) => t.region === own) ?? { region: own, variables: {} },
          commandEnv,
        );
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
      env: script === REBUILD && !args.includes(STAFF) ? ownEnv : commandEnv,
      log: (line) => log(`after: ${line}`),
    });
    if (code === REGION_LEFT_OUT && script === REBUILD && args.includes(STAFF)) {
      result[entry] = {
        result: 'failed',
        reason: 'a database another region serves did not answer',
        byHand: staffByHand(prepared),
      };
      continue;
    }
    if (code !== 0) {
      throw new StandbyError('AFTER', `pnpm ${entry} exited with ${code}`);
    }
    result[entry] = { result: 'ran', seconds: Math.round((Date.now() - started) / 100) / 10 };
  }
  if (typeof scripts[REBUILD] !== 'string') return result;
  const { regionRebuildMs } = { ...DEFAULT_HOSTING_WAITS, ...waits };
  for (const [region, target] of otherRegions(prepared, own, regions)) {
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
            byHand: byHand(target, env, prepared),
          };
  }
  return result;
}
