// The hosting switch of the switch-over (docs/design/part-31.md 2.7 stages 7 and 9, 2.8): the
// targets of tools/standby/targets.json (data, so later tracks add theirs) get the new database
// settings and are redeployed in the hosting region next to the standby, with no DNS change; then
// each answers its health check.
//
// A target is `{ name, driver, project?, region?, hostingRegion?, optional?, healthUrl, variables }`.
// `region` is the region of tenants its deployment serves (APP_REGION); `hostingRegion` is where its
// functions stay whatever STANDBY_HOSTING_REGION says (the North American project of track TS7B,
// part 31 2.20: only its platform database moves). An `optional` target whose `project` variable is
// empty is left out of the switch, with one line here and one in the report; once that variable is
// set it needs its values like any other. Its new values come from
// `SWITCH_<TARGET>_<VARIABLE>` (both upper case, `-` written `_`); `TENANT_DATABASE_URL_*` (any
// `<NAME>_*`) stands for `<NAME>_<ID>` of every tenant database id of the environment besides `main`
// (`loadDbEnv`). `<domain>` in `healthUrl` is `APP_DOMAIN`. `prepareHosting` refuses, before stage 1,
// every target whose values are not all there, naming the missing variables (never a value).
//
// `opsVariables` (the target `admin` alone, whose host does the background work of the staff side) are
// the addresses of `erp_ops`, with new values from `SWITCH_ADMIN_OPS_*` in the same way. They go along
// all or none (`opsValues`): a part of them is refused; none is refused before a planned switch unless
// `SWITCH_ADMIN_OPS=none` says that this host has none, and a disaster switch goes on without them and
// its report names the addresses that still lead to the old primary (`opsLeft`). Each must connect as
// `erp_ops`, and no plain variable may.
//
// Drivers, each `{ apply(target, variables, { region, log }) }`:
//   vercel  Vercel's REST API with VERCEL_TOKEN and VERCEL_ORG_ID (the deploy secrets of part 1; the
//           team id is the `teamId` of every call): each variable upserted for the production target
//           (POST /v10/projects/{id}/env?upsert=true), the project's function region set
//           (PATCH /v9/projects/{id}, resourceConfig.functionDefaultRegions), then a production
//           redeploy of the newest ready production deployment (GET /v7/deployments, POST
//           /v13/deployments with `deploymentId`), waited for (GET /v13/deployments/{id}). A
//           deployment the API did not place in the region (its `regions`) is cancelled (PATCH
//           /v12/deployments/{id}/cancel) and the commit is deployed with the command line the
//           workflow pins (vercel@68.9.0, `pull`, `build --prod`, `deploy --prebuilt --prod`) from a
//           temporary checkout whose vercel.json files carry the region (tools/deploy/regions.mjs).
//           Every message is cleaned of the token and the values. The region the operator's
//           STANDBY_HOSTING_REGION names is set on every switch, the switch back included; before a
//           planned switch `assertRegionMoves` reads where production runs (GET /v7/deployments, GET
//           /v13/deployments/{id}, `regions`) and refuses when it is there already.
//   manual  prints the variable names to set (never a value) and the redeploy to make; the stage is
//           recorded as waiting and the switch stops; `--resume` goes on once the operator did it.
//   local   calls the function the caller passes (tests and the rehearsal, which restart the
//           in-process API there) with the new variables; the command line has none to pass.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DbEnvError, loadDbEnv } from '../../packages/db/src/env.ts';
import { secretsOf } from '../backup/restore.mjs';
import { cleaner } from '../backup/run.mjs';
import { REGION } from '../deploy/regions.mjs';
import { FENCE_ALLOWED } from './fence.mjs';
import { waitFor } from './pg-local.mjs';
import { StandbyError, withoutSecrets } from './secrets.mjs';
import { checkTargets, DRIVERS, refuse, WILDCARD } from './targets.mjs';

export { checkTargets, DRIVERS, readTargets, TARGETS_FILE } from './targets.mjs';

export const VERCEL_API = 'https://api.vercel.com';
/** The command line the workflow deploys with (.github/workflows/ci.yml, job `deploy`). */
export const PINNED_VERCEL_CLI = 'vercel@68.9.0';
/** The deadlines and intervals of the hosting stages, in milliseconds; tests shorten them. */
export const DEFAULT_HOSTING_WAITS = Object.freeze({
  healthMs: 600_000,
  healthIntervalMs: 5_000,
  requestMs: 30_000,
  deployReadyMs: 900_000,
  deployPollMs: 5_000,
  // The extra `jobs:rebuild` of another region (after-switch.mjs): it never holds up the switch.
  regionRebuildMs: 120_000,
});

const DOMAIN = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]+)?$/i;
const COMMIT = /^[0-9a-f]{7,40}$/;

/** The login role of the background work of the staff side (docs/contracts/tenancy.md 4.1). */
const OPS_ROLE = 'erp_ops';
/** The roles no plain variable may connect as: those the fence lets in, and erp_ops. */
const NOT_PLAIN = Object.freeze([...FENCE_ALLOWED, OPS_ROLE]);
const NOT_PLAIN_URL = new RegExp(`://(${NOT_PLAIN.join('|')})[:@]`, 'i');

/** `name` percent-decoded, or as it is written where it does not decode, as the driver does. */
function decoded(name) {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** The name and each `user` of the query of a text `new URL` reads; empty for any other text. */
function namesOfUrl(value) {
  try {
    const { username, searchParams } = new URL(value);
    return [decoded(username), ...searchParams.getAll('user')];
  } catch {
    return [];
  }
}

/**
 * Every name `value` could connect as: the name, and each `user` of the query, which the driver sends
 * instead. Read as a URL and, beside it, as the driver cuts the text itself (`parseUrl` of postgres):
 * it also takes what `new URL` refuses, such as several hosts with their ports or a `#` in the password.
 */
function namesOf(value) {
  const at = value.indexOf('://');
  if (at < 0) return [];
  const [, authority, rest] = /^([^/?]*)(.*)$/s.exec(value.slice(at + 3));
  const userinfo = authority.slice(0, Math.max(0, authority.lastIndexOf('@')));
  return [
    decoded(userinfo.split(':')[0]),
    ...namesOfUrl(`postgres://x${rest}`).slice(1),
    ...namesOfUrl(value),
  ];
}

/** The role of NOT_PLAIN that `value` connects as, or undefined; the text as it is written counts too. */
function notPlainRole(value) {
  return [NOT_PLAIN_URL.exec(value)?.[1] ?? '', ...namesOf(value)]
    .map((name) => name.toLowerCase())
    .find((name) => NOT_PLAIN.includes(name));
}

/** Whether `value` is a PostgreSQL URL that connects as erp_ops and as nobody else. */
function connectsAsOps(value) {
  const names = namesOf(value);
  return (
    /^postgres(ql)?:\/\//i.test(value) &&
    namesOfUrl(value).length > 0 &&
    names.every((name) => name === OPS_ROLE)
  );
}

/** The address variables of erp_ops: `OPS_*DATABASE_URL*`, with the prefix a target or a switch adds. */
export const OPS_URL = /^(?:[A-Z0-9_]+_)?OPS_[A-Z0-9_]*DATABASE_URL(?:_[A-Z0-9_]+)?$/;
const OPS_VARIABLE = /^OPS_[A-Z0-9_]*DATABASE_URL(?:_\*|_[A-Z0-9_]+)?$/;
/** The one target with `opsVariables`: its host runs the background work of the staff side. */
const OPS_TARGET = 'admin';

/** Refuses `opsVariables` anywhere but at `admin`, and an address of erp_ops among the plain ones. */
function checkOpsVariables(targets) {
  for (const t of targets) {
    const plain = t.variables.find((v) => OPS_VARIABLE.test(v));
    if (plain) throw refuse(`the target "${t.name}" lists ${plain} outside opsVariables`);
    if (t.opsVariables === undefined) continue;
    if (t.name !== OPS_TARGET) {
      throw refuse(`the target "${t.name}" has opsVariables; only "${OPS_TARGET}" may`);
    }
    const list = t.opsVariables;
    const good = (v) => typeof v === 'string' && OPS_VARIABLE.test(v);
    if (!Array.isArray(list) || list.length === 0 || !list.every(good)) {
      throw refuse(`the opsVariables of "${t.name}" are not a list of OPS_ address variables`);
    }
  }
}

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const upper = (name) => name.toUpperCase().replaceAll('-', '_');

/** The variable that holds the new value of `variable` for the target `name`. */
export function switchVariable(name, variable) {
  return `SWITCH_${upper(name)}_${variable}`;
}

/** The names of `list`, each `<NAME>_*` written out for the tenant database ids `ids`. */
function expand(list, ids) {
  const names = list.flatMap((v) => {
    const wild = WILDCARD.exec(v);
    return wild ? ids.map((id) => `${wild[1]}_${id}`) : [v];
  });
  return [...new Set(names)];
}

/**
 * The new values of the `opsVariables` of `target`: `{ values, missing, left }`. `missing` holds the
 * names of the values a switch is refused for; `left` the variables a disaster switch leaves as they
 * are. Refuses a value that does not connect as erp_ops.
 */
function opsValues(target, env, { ids, mode, log }) {
  const names = expand(target.opsVariables ?? [], ids);
  if (names.length === 0) return { values: {}, missing: [], left: [] };
  const from = (name) => switchVariable(target.name, name);
  const values = Object.fromEntries(names.map((name) => [name, text(env[from(name)])]));
  const given = names.filter((name) => values[name] !== '');
  const flag = switchVariable(target.name, 'OPS');
  const said = text(env[flag]);
  if (said !== '' && said !== 'none') throw refuse(`${flag} is neither empty nor "none"`);
  if (said === 'none') {
    if (given.length > 0) {
      throw refuse(`${flag} is "none", but ${given.map(from).join(', ')} is set`);
    }
    log(`hosting ${target.name}: its host has no address of ${OPS_ROLE} (${flag} is "none")`);
    return { values: {}, missing: [], left: [] };
  }
  for (const name of given) {
    if (!connectsAsOps(values[name])) {
      throw refuse(`${from(name)} does not connect as ${OPS_ROLE}; nothing was changed`);
    }
  }
  if (given.length === names.length) return { values, missing: [], left: [] };
  const missing = names.filter((name) => values[name] === '');
  if (given.length > 0 || mode === 'planned') {
    return { values: {}, missing: missing.map(from), left: [], none: given.length === 0 && flag };
  }
  log(
    `hosting ${target.name}: no new value for ${names.join(', ')}; where its host has them they still lead to the old primary`,
  );
  return { values: {}, missing: [], left: names };
}

/** The tenant database ids of `env` besides `main`, as in `TENANT_DATABASE_URL_<ID>`. */
function tenantIds(env) {
  let db;
  try {
    db = loadDbEnv('migrator', env);
  } catch (e) {
    if (e instanceof DbEnvError) throw refuse(e.message);
    throw refuse('the database environment could not be read');
  }
  return Object.keys(db.tenantUrls)
    .filter((id) => id !== 'main')
    .map((id) => id.toUpperCase())
    .sort();
}

/**
 * The targets of a run, ready for the stages: `{ targets, region, notSwitched, opsLeft }`, each target
 * `{ name, driver, project, projectId, region, hostingRegion, optional, healthUrl, variables }` with
 * `variables` the new values by variable name. `notSwitched` holds, by name, why an `optional`
 * target is left out (its `project` variable is empty); `log` gets one line for each. The new values
 * of `opsVariables` are among `variables`; `opsLeft` holds, by target name, those a disaster switch
 * (`mode`; without one the rules of a planned switch hold) leaves on the old primary.
 * `driver` (`--driver`) replaces every target's driver; `local` is the caller's function of the
 * driver `local`. Refuses (StandbyError, names only) a bad driver, a `local` driver without a caller,
 * a plain value that connects as erp_replicator, erp_migrator, erp_backup or erp_ops, an address of
 * erp_ops that connects as anybody else or is there without the others,
 * and every value a target needs but `env` lacks: the SWITCH_ values, APP_DOMAIN for `<domain>`, and
 * for the driver `vercel` VERCEL_TOKEN, VERCEL_ORG_ID, the project's variable and, unless the target
 * has a `hostingRegion`, STANDBY_HOSTING_REGION (three letters and a digit).
 */
export function prepareHosting(
  targets,
  env,
  { driver, local, log = () => {}, mode = 'planned' } = {},
) {
  checkTargets(targets);
  checkOpsVariables(targets);
  if (driver !== undefined && !DRIVERS.includes(driver)) {
    const shown = /^[a-z]{1,10}$/.test(driver) ? `"${driver}" ` : '';
    throw refuse(`--driver ${shown}is not one of ${DRIVERS.join(', ')}`);
  }
  const notSwitched = {};
  const kept = targets.filter((t) => {
    if (!t.optional || text(env[t.project]) !== '') return true;
    notSwitched[t.name] = `${t.project} is not set`;
    log(`hosting ${t.name}: left out of this switch, ${notSwitched[t.name]}`);
    return false;
  });
  const drivers = kept.map((t) => driver ?? t.driver);
  if (drivers.includes('local') && typeof local !== 'function') {
    throw refuse(
      'the driver local needs a caller: it calls a function given by the code that runs the switch ' +
        '(the tests and the rehearsal); from the command line use --driver vercel or --driver manual',
    );
  }
  const wild = (t) => [...t.variables, ...(t.opsVariables ?? [])].some((v) => WILDCARD.test(v));
  const ids = kept.some(wild) ? tenantIds(env) : [];
  const missing = [];
  const opsLeft = {};
  let noneHint = '';
  const need = (name) => {
    const value = text(env[name]);
    if (value === '' && !missing.includes(name)) missing.push(name);
    return value;
  };
  const region = text(env.STANDBY_HOSTING_REGION);
  const prepared = kept.map((t, i) => {
    const variables = {};
    for (const name of expand(t.variables, ids)) {
      const from = switchVariable(t.name, name);
      variables[name] = need(from);
      const role = notPlainRole(variables[name]);
      if (role === OPS_ROLE) {
        throw refuse(
          `${from} connects as ${role}, which only the OPS_ addresses do; nothing was changed`,
        );
      }
      if (role) {
        throw refuse(
          `${from} connects as ${role}; a hosting project gets the application roles only, nothing was changed`,
        );
      }
    }
    const ops = opsValues(t, env, { ids, mode, log });
    Object.assign(variables, ops.values);
    missing.push(...ops.missing);
    if (ops.left.length > 0) opsLeft[t.name] = ops.left;
    if (ops.none) noneHint = ` (a host without any address of ${OPS_ROLE}: set ${ops.none}=none)`;
    let healthUrl = t.healthUrl;
    if (healthUrl.includes('<domain>')) {
      const domain = need('APP_DOMAIN');
      if (domain !== '' && !DOMAIN.test(domain)) throw refuse('APP_DOMAIN is not a plain hostname');
      healthUrl = healthUrl.replaceAll('<domain>', domain);
    }
    const out = { name: t.name, driver: drivers[i], healthUrl, variables };
    for (const key of ['project', 'region', 'hostingRegion', 'optional']) {
      if (t[key]) out[key] = t[key];
    }
    if (drivers[i] === 'vercel') {
      need('VERCEL_TOKEN');
      need('VERCEL_ORG_ID');
      if (!t.project) throw refuse(`the target "${t.name}" of the driver vercel names no project`);
      out.projectId = need(t.project);
      if (!t.hostingRegion) need('STANDBY_HOSTING_REGION');
    }
    return out;
  });
  if (missing.length > 0) {
    throw refuse(
      `these variables are not set: ${missing.join(', ')}${noneHint}; nothing was changed`,
    );
  }
  if (region !== '' && !REGION.test(region)) {
    throw refuse(
      'STANDBY_HOSTING_REGION is not a hosting region (three lowercase letters and a digit, such as lhr1)',
    );
  }
  return { targets: prepared, region: region || undefined, notSwitched, opsLeft };
}

// ---------- running a command ----------

/** The exit code of a command its `timeoutMs` ended. */
export const TIMED_OUT = 124;

/**
 * Runs `command args` without a shell in `cwd` with `env`; every line it prints goes to `log`.
 * Resolves to its exit code (a command that cannot start is 127; one that `timeoutMs` ends is
 * TIMED_OUT, at once, whether or not what it started has ended too).
 */
export function runCommand(command, args, { cwd, env, log = () => {}, timeoutMs } = {}) {
  return new Promise((done) => {
    let child;
    try {
      child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch {
      done(127);
      return;
    }
    for (const stream of [child.stdout, child.stderr]) {
      let rest = '';
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => {
        const lines = (rest + chunk).split('\n');
        rest = lines.pop() ?? '';
        for (const line of lines) if (line.trim() !== '') log(line);
      });
      stream.on('end', () => {
        if (rest.trim() !== '') log(rest);
      });
    }
    const timer =
      timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            child.kill();
            done(TIMED_OUT);
          }, timeoutMs);
    child.on('error', () => {
      clearTimeout(timer);
      done(127);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      done(code ?? 1);
    });
  });
}

// ---------- the driver vercel ----------

/** A cleaner over the token and every new value of a target (as written and, for a URL, its parts). */
function valueCleaner(token, variables) {
  return cleaner([token, ...Object.values(variables).flatMap((v) => [v, ...secretsOf(v)])]);
}

const sameList = (a, b) =>
  Array.isArray(a) && a.length === b.length && a.every((x, i) => x === b[i]);

/** The commit of a deployment of the list: Git metadata the CLI or the Git integration recorded. */
function commitOf(deployment) {
  const meta = deployment?.meta ?? {};
  const sha =
    meta.githubCommitSha ?? meta.gitCommitSha ?? meta.gitlabCommitSha ?? deployment?.gitSource?.sha;
  return typeof sha === 'string' && COMMIT.test(sha) ? sha : undefined;
}

/**
 * The driver `vercel`. `options`: `env` (VERCEL_TOKEN, VERCEL_ORG_ID), `baseUrl` (default Vercel's
 * API; the tests' stand-in), `fetch`, `run` (`runCommand`), `root` (the repository whose git and
 * tools/deploy/regions.mjs the fallback uses), `waits` (DEFAULT_HOSTING_WAITS).
 */
export function vercelDriver(options = {}) {
  const {
    env = process.env,
    baseUrl = VERCEL_API,
    fetch = globalThis.fetch,
    run = runCommand,
    root = join(dirname(fileURLToPath(import.meta.url)), '../..'),
    waits = {},
  } = options;
  const w = { ...DEFAULT_HOSTING_WAITS, ...waits };
  const token = text(env.VERCEL_TOKEN);
  const teamId = text(env.VERCEL_ORG_ID);

  /** `{ api, fail }`: one REST call, and an error, whose messages went through `clean`. */
  function caller(clean) {
    const fail = (code, message) => new StandbyError(code, clean(message));
    const api = async (method, path, { query = {}, body } = {}) => {
      const url = new URL(path, baseUrl);
      for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
      url.searchParams.set('teamId', teamId);
      let res;
      try {
        res = await fetch(url, {
          method,
          headers: {
            authorization: `Bearer ${token}`,
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(w.requestMs),
        });
      } catch (e) {
        throw fail(
          'VERCEL',
          `Vercel could not be reached for ${method} ${path}: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
      const raw = await res.text().catch(() => '');
      let json;
      try {
        json = raw === '' ? {} : JSON.parse(raw);
      } catch {
        json = undefined;
      }
      if (!res.ok) {
        const why = json?.error?.message ?? json?.message;
        throw fail(
          'VERCEL',
          `Vercel answered ${res.status} to ${method} ${path}${typeof why === 'string' ? `: ${why.slice(0, 200)}` : ''}`,
        );
      }
      if (json === undefined)
        throw fail('VERCEL', `Vercel answered ${method} ${path} without JSON`);
      return json;
    };
    return { api, fail };
  }

  /** The newest ready production deployment of the target's project, as the list gives it. */
  async function productionDeployment(target, { api, fail }) {
    const list = await api('GET', '/v7/deployments', {
      query: { projectId: target.projectId, target: 'production', state: 'READY', limit: '1' },
    });
    const current = Array.isArray(list.deployments) ? list.deployments[0] : undefined;
    const id = current?.uid ?? current?.id;
    if (typeof id !== 'string') {
      throw fail('VERCEL', `the project of "${target.name}" has no ready production deployment`);
    }
    return { current, id };
  }

  /** The regions the target's production deployment runs in; undefined when Vercel names none. */
  async function productionRegions(target) {
    const calls = caller(valueCleaner(token, target.variables));
    const { id } = await productionDeployment(target, calls);
    const { regions } = await calls.api('GET', `/v13/deployments/${encodeURIComponent(id)}`);
    return Array.isArray(regions) && regions.length > 0 ? regions : undefined;
  }

  async function apply(target, variables, { region, log = () => {} }) {
    const clean = valueCleaner(token, variables);
    const project = target.projectId;
    const { api, fail } = caller(clean);

    const envPath = `/v10/projects/${encodeURIComponent(project)}/env`;
    for (const [key, value] of Object.entries(variables)) {
      await api('POST', envPath, {
        query: { upsert: 'true' },
        body: { key, value, type: 'encrypted', target: ['production'] },
      });
    }
    log(`hosting ${target.name}: ${Object.keys(variables).join(', ')} set for production (vercel)`);
    await api('PATCH', `/v9/projects/${encodeURIComponent(project)}`, {
      body: { resourceConfig: { functionDefaultRegions: [region] } },
    });
    const { current, id: currentId } = await productionDeployment(target, { api, fail });
    const commit = commitOf(current);
    const created = await api('POST', '/v13/deployments', {
      body: {
        name: typeof current.name === 'string' ? current.name : target.name,
        project,
        deploymentId: currentId,
        target: 'production',
      },
    });
    if (typeof created.id !== 'string') {
      throw fail('VERCEL', `Vercel created no deployment of "${target.name}"`);
    }
    if (sameList(created.regions, [region])) {
      await waitReady(api, created.id, target, fail);
      log(`hosting ${target.name}: deployment ${created.id} is ready in ${region} (vercel api)`);
      return { result: 'deployed', via: 'api', deployment: created.id, region, commit };
    }
    // The API placed the deployment elsewhere (the vercel.json of the build names `fra1`): cancel
    // it before it serves, and deploy the same commit with the region in the files.
    log(
      `hosting ${target.name}: the API put deployment ${created.id} in ${Array.isArray(created.regions) ? created.regions.join(', ') : 'an unknown region'}, not ${region}; cancelling it and deploying with the command line`,
    );
    try {
      await api('PATCH', `/v12/deployments/${encodeURIComponent(created.id)}/cancel`);
    } catch (e) {
      log(`hosting ${target.name}: the cancel was refused (${clean(e.message)}); going on`);
    }
    if (!commit) {
      throw fail(
        'VERCEL',
        `the production deployment of "${target.name}" names no commit to deploy again; deploy it in ${region} by hand and resume with --driver manual`,
      );
    }
    await deployWithCli({ target, project, commit, region, log, clean });
    return { result: 'deployed', via: 'cli', region, commit, cancelled: created.id };
  }

  async function waitReady(api, id, target, fail) {
    let outcome;
    try {
      // A refused call ends the wait at once (as an outcome), instead of being asked again.
      outcome = await waitFor(
        async () => {
          try {
            const d = await api('GET', `/v13/deployments/${encodeURIComponent(id)}`);
            const state = d.readyState ?? d.status;
            return ['READY', 'ERROR', 'CANCELED'].includes(state) ? { state } : false;
          } catch (error) {
            return { error };
          }
        },
        { timeoutMs: w.deployReadyMs, intervalMs: w.deployPollMs, label: 'the deployment' },
      );
    } catch {
      throw fail(
        'TIMEOUT',
        `the deployment ${id} of "${target.name}" was not ready within ${w.deployReadyMs / 1000} s`,
      );
    }
    if (outcome.error) throw outcome.error;
    if (outcome.state !== 'READY') {
      throw fail('VERCEL', `the deployment ${id} of "${target.name}" ended ${outcome.state}`);
    }
  }

  async function deployWithCli({ target, project, commit, region, log, clean }) {
    const dir = mkdtempSync(join(tmpdir(), 'erp-standby-deploy-'));
    const checkout = join(dir, 'checkout');
    const say = (line) => log(`hosting ${target.name}: ${clean(line)}`);
    const shown = (command, args) =>
      [command, ...args.map((a) => (a.startsWith('--token=') ? '--token=***' : a))].join(' ');
    const step = async (command, args, opts = {}) => {
      say(`$ ${shown(command, args)}`);
      const code = await run(command, args, { env: plainEnv, log: say, ...opts });
      if (code !== 0) {
        throw new StandbyError('VERCEL', clean(`${shown(command, args)} exited with ${code}`));
      }
    };
    // An install and a build run other people's code: they get none of the switch's secrets.
    const plainEnv = withoutSecrets(env);
    const cliEnv = { ...plainEnv, VERCEL_PROJECT_ID: project, VERCEL_ORG_ID: teamId };
    let added = false;
    try {
      if (
        (await run('git', ['-C', root, 'cat-file', '-e', `${commit}^{commit}`], {
          env: plainEnv,
        })) !== 0
      ) {
        // No `--depth`: in a full clone it would mark the commit shallow and cut the operator's
        // history there; a shallow clone stays as shallow as it was.
        await step('git', ['-C', root, 'fetch', 'origin', commit]);
      }
      await step('git', ['-C', root, 'worktree', 'add', '--detach', checkout, commit]);
      added = true;
      await step(process.execPath, [
        join(root, 'tools/deploy/regions.mjs'),
        '--region',
        region,
        '--root',
        checkout,
      ]);
      await step('pnpm', ['install', '--frozen-lockfile'], { cwd: checkout });
      for (const args of [
        ['pull', '--yes', '--environment=production'],
        ['build', '--prod'],
        ['deploy', '--prebuilt', '--prod'],
      ]) {
        await step('pnpm', ['dlx', PINNED_VERCEL_CLI, ...args, `--token=${token}`], {
          cwd: checkout,
          env: cliEnv,
        });
      }
      say(`commit ${commit} deployed in ${region} with the command line`);
    } finally {
      if (added)
        await run('git', ['-C', root, 'worktree', 'remove', '--force', checkout], {
          env: plainEnv,
        });
      rmSync(dir, { recursive: true, force: true });
    }
  }

  return { apply, productionRegions };
}

// ---------- the drivers manual and local ----------

/** The driver `manual`: prints what the operator does; the stage waits for `--resume`. */
export function manualDriver() {
  return {
    async apply(target, variables, { region, log = () => {} }) {
      const names = Object.keys(variables);
      log(
        `hosting ${target.name} (manual): set ${names.join(', ')} on its host, each to the value of ${switchVariable(target.name, '<NAME>')}`,
      );
      log(
        `hosting ${target.name} (manual): then redeploy the commit now in production${region ? ` in ${region}` : ' next to the standby'}; run again with --resume once it serves`,
      );
      return { result: 'waiting', variables: names };
    },
  };
}

/** The driver `local`: `fn(target, variables, { region })` applies the values (it restarts the API). */
export function localDriver(fn) {
  return {
    async apply(target, variables, { region }) {
      await fn(target, { ...variables }, { region });
      return { result: 'applied', variables: Object.keys(variables) };
    },
  };
}

// ---------- before stage 1 ----------

/**
 * Refuses a planned switch that would leave the functions where they are: a project of the driver
 * `vercel` whose production deployment runs in exactly `region` (STANDBY_HOSTING_REGION) already.
 * The driver sets the region the variable names, so on the switch back a variable that still names
 * the first switch's region would leave the functions away from the database, silently. A call the
 * API refuses is a refusal too; a deployment without regions prints a line and the switch goes on.
 * A target with a `hostingRegion` stays where it is on every switch, so it is not asked about.
 */
export async function assertRegionMoves(prepared, { region, log = () => {}, drivers }) {
  for (const target of prepared) {
    if (target.driver !== 'vercel' || target.hostingRegion) continue;
    const regions = await drivers.vercel.productionRegions(target);
    if (!regions) {
      log(
        `hosting ${target.name}: Vercel names no region for the production deployment; check that STANDBY_HOSTING_REGION (${region}) is the region next to the database this switch opens`,
      );
    } else if (sameList(regions, [region])) {
      throw new StandbyError(
        'HOSTING',
        `the target "${target.name}" already runs in ${region}, the value of STANDBY_HOSTING_REGION: set it to the region next to the database this switch opens (it may still name the last switch's); nothing was changed`,
      );
    }
  }
}

// ---------- the stages ----------

/** What the message of a failed `optional` target adds: how the switch ends without it. */
const withoutIt = (target) =>
  target.optional ? `; to end the switch without it, empty ${target.project}` : '';

/**
 * Stage `hosting`: every target through its driver, in order. `options`: `region` (of the targets
 * without a `hostingRegion`), `log`, `drivers` (by name). Returns `{ result, waiting }`, `result` by
 * target name, `waiting` when a target waits for the operator (driver `manual`).
 */
export async function hostingStage(prepared, { region, log, drivers }) {
  const result = {};
  for (const target of prepared) {
    const driver = drivers[target.driver];
    try {
      result[target.name] = await driver.apply(target, target.variables, {
        region: target.hostingRegion ?? region,
        log,
      });
    } catch (e) {
      if (e instanceof StandbyError) {
        e.message = `the target "${target.name}": ${e.message}${withoutIt(target)}`;
        throw e;
      }
      throw new StandbyError(
        'HOSTING',
        `the target "${target.name}": ${e instanceof Error ? e.message : String(e)}${withoutIt(target)}`,
      );
    }
  }
  const waiting = Object.values(result).some((r) => r?.result === 'waiting');
  return { result, waiting };
}

const REGION_ID = /^[a-z]{2,8}$/;

/** The region a health answer names; undefined when it is no JSON or names none. */
async function regionOf(res) {
  const body = await res.json().catch(() => undefined);
  return typeof body?.region === 'string' ? body.region : undefined;
}

/**
 * Stage `health`: every target's `healthUrl` answers 200 within `waits.healthMs` (default 10
 * minutes), asked every `waits.healthIntervalMs`. An answer that names another region than the
 * target's is not healthy: that project runs with another region's settings. One that names none
 * counts (the staff API, a build from before TS7BS17). Returns the time each took, by target name.
 */
export async function healthStage(prepared, { fetch = globalThis.fetch, waits = {} } = {}) {
  const w = { ...DEFAULT_HOSTING_WAITS, ...waits };
  const one = async (target) => {
    const started = Date.now();
    const deadline = started + w.healthMs;
    let last = 'no answer';
    try {
      await waitFor(
        async () => {
          try {
            const left = Math.max(1, Math.min(w.requestMs, deadline - Date.now()));
            const res = await fetch(target.healthUrl, {
              method: 'GET',
              redirect: 'manual',
              signal: AbortSignal.timeout(left),
            });
            last = `answer ${res.status}`;
            if (res.status !== 200 || !target.region) {
              await res.body?.cancel?.().catch(() => {});
              return res.status === 200;
            }
            const region = await regionOf(res);
            if (region === undefined || region === target.region) return true;
            last = `answer 200 of region ${REGION_ID.test(region) ? region : 'unknown'}, not ${target.region}`;
            return false;
          } catch {
            last = 'no answer';
            return false;
          }
        },
        { timeoutMs: w.healthMs, intervalMs: w.healthIntervalMs, label: 'the health check' },
      );
    } catch {
      throw new StandbyError(
        'HEALTH',
        `the target "${target.name}" did not answer 200 within ${w.healthMs / 1000} s (last: ${last})${withoutIt(target)}`,
      );
    }
    return { result: 'healthy', afterSeconds: Math.round((Date.now() - started) / 100) / 10 };
  };
  const settled = await Promise.allSettled(prepared.map(one));
  const failed = settled.find((s) => s.status === 'rejected');
  if (failed) throw failed.reason;
  const result = {};
  prepared.forEach((t, i) => {
    result[t.name] = settled[i].value;
  });
  return result;
}
