// The settings of a client project against the region it is deployed for (security review of track
// TS7B, F1): `node tools/deploy/region-env.mjs --region <region of tenants> [--root <dir>]` reads the
// production variables `vercel pull` wrote (.vercel/.env.production.local under the root, default the
// working directory) and exits 1 when the project would run as another region's. Job `deploy` of
// .github/workflows/ci.yml runs it for both client projects and the staff project (`--region eu`)
// between `vercel pull` and `vercel build`.
//   every one    refused with the key ring of the queue's credentials, which only the job workers and
//                the operator's machine have (docs/THREAT_MODEL.md, CF-TS6C-3).
//   eu           else refused only when APP_REGION is set to something but `eu`: a missing file, a
//                missing, empty or masked value never stops the deploy of the control plane.
//   any other    a project whose variables were copied from the EU's would serve the EU's tenants a
//                second time, so everything must be there: APP_REGION is that region, no variable
//                names the EU's tenant database, and HOSTING_PROJECT_ID is this very project
//                (VERCEL_PROJECT_ID of the step).
// A variable that is listed without a value (a "sensitive" one cannot be pulled) counts as set.
// Messages name variables, never a value. An unknown option or a missing value exits 2. Plain
// JavaScript without a TypeScript import: the job runs it with `node` alone.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';

export const PULLED_FILE = '.vercel/.env.production.local';
export const REGION_ENV_USAGE =
  'node tools/deploy/region-env.mjs --region <region of tenants> [--root <dir>]';

const CONTROL_PLANE = 'eu';
const REGION_ID = /^[a-z]{2,8}$/;
/** What the EU's project names and a regional one must not: the tenant database `main`. */
const EU_DATABASE = [
  'TENANT_DATABASE_URL',
  'CLIENT_TENANT_DATABASE_URL',
  'DISPATCH_TENANT_DATABASE_URL',
];
/** The key ring of the sealed `dispatch` credentials: with it a hosted project could be the queue. */
const QUEUE_RING = 'DATABASE_DISPATCH_SECRET_KEYS';

/**
 * Why the pulled variables `vars` (null: they could not be read) do not fit a project of `region`
 * whose id is `projectId`: one sentence each, empty when they fit.
 */
export function regionProblems(vars, { region, projectId }) {
  const value = (name) => (vars?.[name] ?? '').trim();
  const appRegion = value('APP_REGION').toLowerCase();
  const ring =
    vars !== null && Object.hasOwn(vars, QUEUE_RING)
      ? [`${QUEUE_RING} is set: only the job workers may open the queue's credentials`]
      : [];
  if (region === CONTROL_PLANE) {
    // `[...]` is how the command line masks a value it may not show.
    const readable = appRegion !== '' && !/^\[.*\]$/.test(appRegion);
    return readable && appRegion !== CONTROL_PLANE
      ? [`APP_REGION is set to another region than ${CONTROL_PLANE}`, ...ring]
      : ring;
  }
  if (vars === null) return [`${PULLED_FILE} could not be read`];
  const problems = [];
  if (appRegion !== region) problems.push(`APP_REGION is not ${region}`);
  for (const name of EU_DATABASE) {
    if (Object.hasOwn(vars, name)) problems.push(`${name} is set: it names the EU's database`);
  }
  problems.push(...ring);
  if (!projectId) problems.push('VERCEL_PROJECT_ID is not set for this step');
  else if (value('HOSTING_PROJECT_ID') !== projectId) {
    problems.push('HOSTING_PROJECT_ID is not the project that is deployed');
  }
  return problems;
}

/** The options `{ region, root }`, or null for anything else. */
function parseArgs(argv) {
  const out = { region: '', root: '.' };
  for (let i = 0; i < argv.length; i += 2) {
    const [option, value] = [argv[i], argv[i + 1]];
    if ((option !== '--region' && option !== '--root') || !value || value.startsWith('--')) {
      return null;
    }
    out[option.slice(2)] = value;
  }
  return REGION_ID.test(out.region) ? out : null;
}

/** The pulled variables under `root`; null when the file is missing or cannot be read. */
function pulledVars(root) {
  try {
    return parseEnv(readFileSync(join(resolve(root), PULLED_FILE), 'utf8'));
  } catch {
    return null;
  }
}

/** The command as a function: the exit code; one line a call to `log`. */
export function runRegionEnv(argv, env = process.env, log = console.log) {
  const args = parseArgs(argv);
  if (!args) {
    log(`usage: ${REGION_ENV_USAGE}`);
    return 2;
  }
  const { region, root } = args;
  const vars = pulledVars(root);
  const problems = regionProblems(vars, {
    region,
    projectId: (env.VERCEL_PROJECT_ID ?? '').trim(),
  });
  if (problems.length > 0) {
    for (const problem of problems) log(`region-env refused: ${problem}`);
    log(`region-env: the project is not deployed; its variables do not fit region ${region}`);
    return 1;
  }
  log(
    vars === null
      ? `region-env: ${PULLED_FILE} could not be read, nothing was compared`
      : `region-env: the production variables fit region ${region}`,
  );
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = runRegionEnv(process.argv.slice(2));
}
