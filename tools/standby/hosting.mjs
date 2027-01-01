// The hosting switch of the switch-over (docs/design/part-31.md 2.7 stages 7 and 9, 2.8): the
// targets of tools/standby/targets.json (data, so later tracks add theirs) get the new database
// settings and are redeployed in the hosting region next to the standby, with no DNS change; then
// each answers its health check.
//
// A target is `{ name, driver, project?, region?, hostingRegion?, healthUrl?, variables,
// optionalVariables?, copyVariables?, optional? }`. `region` is the region of tenants its deployment
// serves (APP_REGION); `hostingRegion` is where its functions stay whatever STANDBY_HOSTING_REGION says
// (the North American project of track TS7B, part 31 2.20: only its platform database moves). Its new
// values come from
// `SWITCH_<TARGET>_<VARIABLE>` (both upper case, `-` written `_`); `TENANT_DATABASE_URL_*` (any
// `<NAME>_*`) stands for `<NAME>_<ID>` of every tenant database id of the environment besides `main`
// (`loadDbEnv`). `<domain>` in `healthUrl` is `APP_DOMAIN`. `prepareHosting` refuses, before stage 1,
// every target whose values are not all there, naming the missing variables (never a value).
//
// Two things may be missing, so that no value that is not there stops a disaster switch (Q31.34): a
// group of `optionalVariables` with none of its values (the variables keep what the host has; some of
// a group is refused; `<NAME>_*` as above, but not first in its group), and a target marked
// `optional: true`. One with a `project` is left out while that variable is empty, with one line here
// and one in the report; once it is set the target needs its values like any other. One without a
// project (the job workers, driver `manual`) is left out with none of its values; a planned switch
// refuses that unless `--no-workers` says none runs: a forgotten worker would keep running against the
// closed side. `healthUrl` may be missing for the driver `manual` only.
//
// `copyVariables` name the reporting copies (read replicas) of the tenant databases: `<NAME>` the one
// of `main`, `<NAME>_*` those of the other databases THIS RUN switches (`databaseIds`), never every id
// of the environment: a database that stays keeps its copy. With its SWITCH_ value such a variable is
// set like any other. Without one it is cleared, not kept: what the host has names a copy of the old
// primary, which goes on answering with frozen data (Q31.34). Clearing never refuses and never stops a
// switch: what could not be cleared is named in the report, to be unset by hand.
//
// Drivers, each `{ apply(target, variables, { region, log }) }`:
//   vercel  Vercel's REST API with VERCEL_TOKEN and VERCEL_ORG_ID (the deploy secrets of part 1; the
//           team id is the `teamId` of every call): each variable upserted for the production target
//           (POST /v10/projects/{id}/env?upsert=true), the entries of the variables to clear taken
//           from production (GET /v10/projects/{id}/env, then DELETE /v9/projects/{id}/env/{envId}
//           for production alone, else PATCH of its `target`), the project's function region set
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
//   manual  prints the variable names to set and to unset (never a value) and the redeploy to make; the stage is
//           recorded as waiting and the switch stops; `--resume` goes on once the operator did it.
//   local   calls the function the caller passes (tests and the rehearsal, which restart the
//           in-process API there) with the new variables, those to clear as empty strings; the
//           command line has none to pass.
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

/** A connection of a role that a hosting project never gets: those the fence lets in. */
const PRIVILEGED_URL = new RegExp(`://(${FENCE_ALLOWED.join('|')})[:@]`, 'i');
const DISPATCH_URL = /:\/\/(erp_dispatch)[:@]/i;

/**
 * The role `value` connects as that the variable `name` may not get, or undefined: one of
 * FENCE_ALLOWED, or erp_dispatch outside `DISPATCH_*`. The role is read as the URL writes it, as the
 * driver reads it (percent-decoded), or as a `user` of the query, which the driver sends instead.
 */
function refusedRole(value, name) {
  const roles = DISPATCH_VARIABLE.test(name) ? FENCE_ALLOWED : [...FENCE_ALLOWED, DISPATCH_ROLE];
  const names = [PRIVILEGED_URL.exec(value)?.[1], DISPATCH_URL.exec(value)?.[1]];
  try {
    const parsed = new URL(value);
    names.push(parsed.searchParams.get('user'), decodeURIComponent(parsed.username));
  } catch {
    // Not a URL, or a name that does not decode: the text as it is written was looked at.
  }
  return names
    .map((role) => (typeof role === 'string' ? role.toLowerCase() : ''))
    .find((role) => roles.includes(role));
}

/** The role the job workers' queue connection uses, in `DISPATCH_*` variables only. */
const DISPATCH_ROLE = 'erp_dispatch';
const DISPATCH_VARIABLE = /^DISPATCH_/;
/** What the health stage records for a target without a health address. */
export const NO_HEALTH_LINE =
  'look at Operations in the staff app: each worker seen less than 30 seconds ago';

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const upper = (name) => name.toUpperCase().replaceAll('-', '_');

/** The variable that holds the new value of `variable` for the target `name`. */
export function switchVariable(name, variable) {
  return `SWITCH_${upper(name)}_${variable}`;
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

/** `a`, `a and b`, `a, b and c`. */
const listed = (names) =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];

/** What the variables of the reporting copies name on a host the switch has passed by. */
const oldCopies = (names) =>
  names.length > 1 ? 'they name copies of the old primaries' : 'it names a copy of the old primary';

/** Whether the one thing target `t` gets from a switch is the platform database. */
const platformOnly = (t) =>
  t.variables.every((v) => v === 'PLATFORM_DATABASE_URL') &&
  !t.optionalVariables &&
  !t.copyVariables;

/** The line of the plan and the report for the `names` that are cleared for the target `name`. */
export function clearedLine(name, names) {
  const many = names.length > 1;
  return `${name}: ${listed(names)} ${many ? 'are' : 'is'} cleared: ${oldCopies(names)}; exports read ${many ? 'the databases themselves until they name copies of the new ones' : 'the database itself until it names a copy of the new one'}`;
}

/** The line of the report for the `names` that could not be cleared for the target `name`, and why. */
const unclearedLine = (name, { names, why }) =>
  `${name}: ${listed(names)} could not be cleared (${why}): ${oldCopies(names)}; unset ${listed(names)} of ${name} by hand, then redeploy`;

/**
 * The targets of a run, ready for the stages: `{ targets, region, notSwitched, leftOut }`, each target
 * `{ name, driver, project, projectId, region, hostingRegion, optional, healthUrl, variables, cleared }`
 * with `variables` the new values by variable name and `cleared` the `copyVariables` without a value,
 * which its driver unsets. `databaseIds` are the tenant databases this run switches (ids as in the
 * registry; default every one of the environment); only their copies are set or cleared. `driver`
 * (`--driver`) replaces every target's driver; `local` is the caller's function of the driver `local`.
 *
 * `notSwitched` holds, by name, why a target whose `project` variable is empty is left out; `log` gets
 * one line for each. `leftOut` (`[{ target, line }]`) names what keeps its settings: a group of
 * `optionalVariables` without any value, and an `optional` target without a project and without any
 * value (a job worker). With `mode` `planned` such a target is refused unless `noWorkers`.
 *
 * With `region` (the serving region, the targets' field) only its targets are prepared; none is an
 * empty list. A target that gets the platform database and nothing else (the project of another region)
 * is prepared exactly when the run moves that database (`movesPlatform`), whatever `region` is.
 *
 * Refuses (StandbyError, names only) a bad driver, a `local` driver without a caller, a value that
 * connects as erp_replicator, erp_migrator or erp_backup (or as erp_dispatch outside `DISPATCH_*`), and
 * every value a target needs but `env` lacks: the SWITCH_ values, APP_DOMAIN for `<domain>`, and for the
 * driver `vercel` VERCEL_TOKEN, VERCEL_ORG_ID, the project's variable and, unless the target has a
 * `hostingRegion`, STANDBY_HOSTING_REGION (three letters and a digit).
 */
export function prepareHosting(
  targets,
  env,
  {
    driver,
    local,
    mode,
    noWorkers = false,
    region: serving,
    movesPlatform = true,
    databaseIds,
    log = () => {},
  } = {},
) {
  checkTargets(targets);
  if (driver !== undefined && !DRIVERS.includes(driver)) {
    const shown = /^[a-z]{1,10}$/.test(driver) ? `"${driver}" ` : '';
    throw refuse(`--driver ${shown}is not one of ${DRIVERS.join(', ')}`);
  }
  const concerned = targets.filter((t) =>
    platformOnly(t) ? movesPlatform : serving === undefined || t.region === serving,
  );
  const notSwitched = {};
  const served = concerned.filter((t) => {
    if (!t.optional || t.project === undefined || text(env[t.project]) !== '') return true;
    notSwitched[t.name] = `${t.project} is not set`;
    log(`hosting ${t.name}: left out of this switch, ${notSwitched[t.name]}`);
    return false;
  });
  if (served.some((t) => (driver ?? t.driver) === 'local') && typeof local !== 'function') {
    throw refuse(
      'the driver local needs a caller: it calls a function given by the code that runs the switch ' +
        '(the tests and the rehearsal); from the command line use --driver vercel or --driver manual',
    );
  }
  const listedBy = (t) => [...t.variables, ...(t.optionalVariables ?? []).flat()];
  const ids = served.some((t) => listedBy(t).some((v) => WILDCARD.test(v))) ? tenantIds(env) : [];
  const expand = (v) => {
    const wild = WILDCARD.exec(v);
    return wild ? ids.map((id) => `${wild[1]}_${id}`) : [v];
  };
  const switched = served.some((t) => t.copyVariables)
    ? (databaseIds ?? ['main', ...tenantIds(env)]).map((id) => id.toUpperCase())
    : [];
  const expandCopy = (v) => {
    const wild = WILDCARD.exec(v);
    if (wild) return switched.filter((id) => id !== 'MAIN').map((id) => `${wild[1]}_${id}`);
    return switched.includes('MAIN') ? [v] : [];
  };
  const missing = [];
  const need = (name) => {
    const value = text(env[name]);
    if (value === '' && !missing.includes(name)) missing.push(name);
    return value;
  };
  const region = text(env.STANDBY_HOSTING_REGION);
  const leftOut = [];
  const forgotten = [];
  const prepared = [];
  for (const t of served) {
    const targetDriver = driver ?? t.driver;
    const required = t.variables.flatMap(expand);
    const groups = (t.optionalVariables ?? []).map((group) => group.flatMap(expand));
    const given = (name) => text(env[switchVariable(t.name, name)]) !== '';
    const copies = [...new Set((t.copyVariables ?? []).flatMap(expandCopy))];
    if (
      t.optional &&
      t.project === undefined &&
      ![...required, ...groups.flat(), ...copies].some(given)
    ) {
      const without = copies.length > 0 ? `, without ${listed(copies)}: ${oldCopies(copies)}` : '';
      leftOut.push({
        target: t.name,
        line: `${t.name}: nothing is switched for it; when it runs, stop it and start it with the new settings by hand${without}`,
      });
      forgotten.push(t.name);
      continue;
    }
    const names = [...required];
    for (const group of groups) {
      if (group.some(given)) {
        names.push(...group);
      } else {
        leftOut.push({
          target: t.name,
          line: `${t.name}: ${listed(group)} ${group.length > 1 ? 'keep their values' : 'keeps its value'}: no ${switchVariable(t.name, group[0])} is set`,
        });
      }
    }
    names.push(...copies.filter(given));
    const cleared = copies.filter((name) => !given(name));
    const variables = {};
    for (const name of [...new Set(names)]) {
      const from = switchVariable(t.name, name);
      variables[name] = need(from);
      const role = refusedRole(variables[name], name);
      if (role) {
        throw refuse(
          `${from} connects as ${role}; a hosting project gets the application roles only, nothing was changed`,
        );
      }
    }
    let healthUrl = t.healthUrl;
    if (healthUrl?.includes('<domain>')) {
      const domain = need('APP_DOMAIN');
      if (domain !== '' && !DOMAIN.test(domain)) throw refuse('APP_DOMAIN is not a plain hostname');
      healthUrl = healthUrl.replaceAll('<domain>', domain);
    }
    const out = { name: t.name, driver: targetDriver, healthUrl, variables, cleared };
    for (const key of ['project', 'region', 'hostingRegion', 'optional']) {
      if (t[key]) out[key] = t[key];
    }
    if (targetDriver === 'vercel') {
      need('VERCEL_TOKEN');
      need('VERCEL_ORG_ID');
      if (!t.project) throw refuse(`the target "${t.name}" of the driver vercel names no project`);
      if (healthUrl === undefined) {
        throw refuse(`the target "${t.name}" of the driver vercel has no http(s) healthUrl`);
      }
      out.projectId = need(t.project);
      if (!t.hostingRegion) need('STANDBY_HOSTING_REGION');
    }
    prepared.push(out);
  }
  if (missing.length > 0) {
    throw refuse(`these variables are not set: ${missing.join(', ')}; nothing was changed`);
  }
  if (mode === 'planned' && !noWorkers && forgotten.length > 0) {
    const named = forgotten.map((name) => `"${name}" (${switchVariable(name, '<NAME>')})`);
    throw refuse(
      `no value is set for ${listed(named)}: a planned switch moves every job worker that runs, or ` +
        'it keeps running against the closed side; set its values, or give --no-workers when none ' +
        'runs; nothing was changed',
    );
  }
  if (region !== '' && !REGION.test(region)) {
    throw refuse(
      'STANDBY_HOSTING_REGION is not a hosting region (three lowercase letters and a digit, such as lhr1)',
    );
  }
  return { targets: prepared, region: region || undefined, notSwitched, leftOut };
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

  /**
   * `{ api, fail }`: one REST call, and an error, whose messages went through `clean`. With `quiet`
   * the error says the status only, nothing of what Vercel wrote.
   */
  function caller(clean) {
    const fail = (code, message) => new StandbyError(code, clean(message));
    const api = async (method, path, { query = {}, body, quiet = false } = {}) => {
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
          `Vercel could not be reached for ${method} ${path}${quiet ? '' : `: ${e instanceof Error ? e.message : String(e)}`}`,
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
          `Vercel answered ${res.status} to ${method} ${path}${typeof why === 'string' && !quiet ? `: ${why.slice(0, 200)}` : ''}`,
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

  /**
   * Takes the variables `names` from production: an entry for production alone is deleted, one it
   * shares with other environments loses production only. Never throws: `{ names, why }` tells what
   * may still be set. The list holds the values of the project's variables: only the ids, the names
   * and the environments of its entries are read, and no message carries Vercel's own words.
   */
  async function clear(project, names, api) {
    const uncleared = new Set();
    let why;
    const failed = (left, error) => {
      for (const name of left) uncleared.add(name);
      why ??=
        error instanceof StandbyError
          ? error.message
          : 'Vercel gave no whole list of the variables';
    };
    const at = `projects/${encodeURIComponent(project)}/env`;
    try {
      const list = await api('GET', `/v10/${at}`, { quiet: true });
      if (!Array.isArray(list.envs)) throw new TypeError('no list');
      for (const entry of list.envs) {
        if (!names.includes(entry?.key)) continue;
        const environments = [entry.target ?? []].flat();
        if (!environments.includes('production')) continue;
        const others = environments.filter((e) => e !== 'production');
        const shared = others.length > 0 || (entry.customEnvironmentIds ?? []).length > 0;
        const path = `/v9/${at}/${encodeURIComponent(entry.id)}`;
        try {
          if (shared) await api('PATCH', path, { body: { target: others }, quiet: true });
          else await api('DELETE', path, { quiet: true });
        } catch (error) {
          failed([entry.key], error);
        }
      }
      const next = list.pagination?.next;
      if (next !== undefined && next !== null) throw new TypeError('one page of several');
    } catch (error) {
      failed(names, error);
    }
    return { names: names.filter((name) => uncleared.has(name)), why };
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
    const toClear = target.cleared ?? [];
    const left = toClear.length > 0 ? await clear(project, toClear, api) : { names: [] };
    const gone = toClear.filter((name) => !left.names.includes(name));
    if (gone.length > 0) {
      log(`hosting ${target.name}: ${gone.join(', ')} cleared for production (vercel)`);
    }
    if (left.names.length > 0) log(`hosting ${unclearedLine(target.name, left)}`);
    const uncleared = left.names.length > 0 ? { uncleared: left } : {};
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
      return {
        result: 'deployed',
        via: 'api',
        deployment: created.id,
        region,
        commit,
        ...uncleared,
      };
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
    return { result: 'deployed', via: 'cli', region, commit, cancelled: created.id, ...uncleared };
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
      if (target.cleared?.length > 0) {
        log(
          `hosting ${target.name} (manual): unset ${target.cleared.join(', ')} on its host: ${oldCopies(target.cleared)}`,
        );
      }
      log(
        `hosting ${target.name} (manual): then redeploy the commit now in production${region ? ` in ${region}` : ' next to the standby'}; run again with --resume once it serves`,
      );
      return { result: 'waiting', variables: names };
    },
  };
}

/** The variables a target loses, as empty strings: an empty value counts as unset. */
export const emptied = (target) =>
  Object.fromEntries((target.cleared ?? []).map((name) => [name, '']));

/**
 * The driver `local`: `fn(target, variables, { region })` applies the values (it restarts the API);
 * a variable to clear comes as an empty string.
 */
export function localDriver(fn) {
  return {
    async apply(target, variables, { region }) {
      await fn(target, { ...variables, ...emptied(target) }, { region });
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
  target.optional && target.project
    ? `; to end the switch without it, empty ${target.project}`
    : '';

/**
 * Stage `hosting`: every target through its driver, in order. `options`: `region` (of the targets
 * without a `hostingRegion`), `log`, `drivers` (by name). Returns `{ result, waiting, cleared }`,
 * `result` by target name, `waiting` when a target waits for the operator (driver `manual`), `cleared`
 * (`[{ target, line }]`) what the report says of the variables the targets lost, or could not lose.
 */
export async function hostingStage(prepared, { region, log, drivers }) {
  const result = {};
  const cleared = [];
  for (const target of prepared) {
    const driver = drivers[target.driver];
    try {
      const { uncleared, ...applied } = await driver.apply(target, target.variables, {
        region: target.hostingRegion ?? region,
        log,
      });
      result[target.name] = applied;
      const gone = (target.cleared ?? []).filter((name) => !uncleared?.names.includes(name));
      if (gone.length > 0)
        cleared.push({ target: target.name, line: clearedLine(target.name, gone) });
      if (uncleared) {
        cleared.push({ target: target.name, line: unclearedLine(target.name, uncleared) });
      }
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
  return { result, waiting, cleared };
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
 * counts (the staff API, a build from before TS7BS17). Returns the time each took, by target name. A
 * target without a `healthUrl` (a job worker) is not asked: `{ result: 'none', line }`.
 */
export async function healthStage(prepared, { fetch = globalThis.fetch, waits = {} } = {}) {
  const w = { ...DEFAULT_HOSTING_WAITS, ...waits };
  const one = async (target) => {
    if (target.healthUrl === undefined) return { result: 'none', line: NO_HEALTH_LINE };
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
