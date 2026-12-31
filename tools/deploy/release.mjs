// Which commit may go live (jobs `migrate` and `deploy` of .github/workflows/ci.yml): an older
// commit never replaces a newer one by itself, however late its run comes or how often it is
// repeated. What is live is read from the repository's own list of deployments (GitHub's REST API,
// environment `hosted-release`): job `deploy` adds one right before its first deploy command, and
// the newest one names the commit that is live, also when that deployment stopped half-way.
//
//   node tools/deploy/release.mjs ask      may GITHUB_SHA go live? Writes `go` and `overtaken`
//                                          (`true` or `false`) to GITHUB_OUTPUT. A commit that a
//                                          newer one overtook ends well with `go=false`: only what
//                                          is unclear, or held by a rollback, is an error. The run's
//                                          page shows a notice, and a warning when the newest
//                                          deployment did not end well: then it may not be live.
//   node tools/deploy/release.mjs record   asks once more, then adds the deployment and writes its
//                                          `id`; the deploy commands come right after it.
//   node tools/deploy/release.mjs end      notes how it ended (DEPLOYMENT_ID, JOB_STATUS).
//
// A rollback on purpose (docs/RUNBOOK.md, "Roll a release back"): the repository variable
// RELEASE_ROLLBACK_TO holds the full id of the one commit that may go live; every other one waits.
// The deployment then notes the newest commit there was before it (`above`), so that the commit
// that was taken back does not come back by a late run; a newer one replaces it as usual.
//
// "Only the head of main" is not the rule on purpose: with two quick merges the older run would
// deploy nothing, and nothing would go live when the newer one fails.
//
// Environment: GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_API_URL, GITHUB_OUTPUT, ROLLBACK_TO.
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ENVIRONMENT = 'hosted-release';
const COMMIT = /^[0-9a-f]{40}$/;
const PAGE = 100;
const TRIES = 3;

export class ReleaseError extends Error {
  name = 'ReleaseError';
}

/** The commit and, of a rollback, the newest commit before it, as a deployment names them. */
function releaseOf(deployment) {
  let payload = deployment.payload;
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch {
      payload = {};
    }
  }
  const { sha } = deployment;
  const above = payload?.above ?? null;
  if (!COMMIT.test(sha) || (above !== null && !COMMIT.test(above))) {
    throw new ReleaseError(`deployment ${deployment.id} names no commit`);
  }
  return { sha, above };
}

/**
 * Whether `sha` may go live. `live` is the newest release (`{ sha, above }`) or null, `rollbackTo`
 * the repository variable, `compare(base, head)` GitHub's word for where `head` stands.
 * Resolves to `{ go, why, above }`; `above` is what the new deployment has to remember.
 */
export async function decide({ sha, live, rollbackTo = '', compare }) {
  if (!COMMIT.test(sha)) throw new ReleaseError('GITHUB_SHA is not a full commit id');
  if (rollbackTo !== '' && !COMMIT.test(rollbackTo)) {
    throw new ReleaseError('RELEASE_ROLLBACK_TO is not a full commit id (40 characters)');
  }
  if (rollbackTo !== '' && rollbackTo !== sha) {
    throw new ReleaseError(
      `held: RELEASE_ROLLBACK_TO names ${rollbackTo}, so ${sha} does not go live; remove the variable and run this job again`,
    );
  }
  if (live === null) return { go: true, why: 'no release is noted yet', above: null };
  if (live.sha === sha) return { go: true, why: 'it is the live commit', above: live.above };
  const newest = live.above ?? live.sha;
  const place = newest === sha ? 'identical' : await compare(newest, sha);
  if (place === 'ahead') return { go: true, why: `it is newer than ${newest}`, above: null };
  if (place === 'diverged' && rollbackTo === sha) {
    return { go: true, why: `on purpose, from another history than ${newest}`, above: null };
  }
  if (place !== 'behind' && place !== 'identical') {
    throw new ReleaseError(`${sha} and ${newest} are on different histories (${place})`);
  }
  if (rollbackTo === sha) {
    return {
      go: true,
      why: `rollback on purpose from ${live.sha}`,
      above: place === 'identical' ? null : newest,
    };
  }
  return {
    go: false,
    why:
      place === 'identical'
        ? `it was rolled back to ${live.sha}`
        : `a newer commit was noted as released before it: ${newest}`,
    above: null,
  };
}

/** GitHub's REST API with the job's own token. Only a read is tried again. */
export function github({ env, fetch = globalThis.fetch, pauseMs = 2000 }) {
  const base = `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}`;
  async function call(method, path, body) {
    for (let attempt = 1; ; attempt++) {
      let answer;
      try {
        answer = await fetch(`${base}${path}`, {
          method,
          headers: {
            accept: 'application/vnd.github+json',
            authorization: `Bearer ${env.GITHUB_TOKEN}`,
            'x-github-api-version': '2022-11-28',
            ...(body ? { 'content-type': 'application/json' } : {}),
          },
          body: body && JSON.stringify(body),
          signal: AbortSignal.timeout(30_000),
        });
      } catch (e) {
        answer = { ok: false, status: e instanceof Error ? e.message : String(e) };
      }
      if (answer.ok) return answer.json();
      const passing = typeof answer.status !== 'number' || answer.status >= 500;
      if (method !== 'GET' || !passing || attempt >= TRIES) {
        throw new ReleaseError(`GitHub answered ${answer.status} to ${method} ${path}`);
      }
      await new Promise((r) => setTimeout(r, pauseMs));
    }
  }
  /** The newest of a list. GitHub promises no order of its lists, so all of it is read. */
  async function newestOf(path, query = '') {
    let newest = null;
    for (let page = 1; ; page++) {
      const list = await call('GET', `${path}?${query}per_page=${PAGE}&page=${page}`);
      if (!Array.isArray(list)) throw new ReleaseError(`GitHub gave no list for ${path}`);
      for (const item of list) if (newest === null || item.id > newest.id) newest = item;
      if (list.length < PAGE) return newest;
    }
  }
  return {
    /** The newest release, `{ id, sha, above }`, or null. */
    async live() {
      const newest = await newestOf('/deployments', `environment=${ENVIRONMENT}&`);
      return newest && { id: newest.id, ...releaseOf(newest) };
    },
    /** How that release ended: `success`, `failure`, or null when it has not said. */
    async ended(id) {
      return (await newestOf(`/deployments/${id}/statuses`))?.state ?? null;
    },
    async compare(baseSha, headSha) {
      return (await call('GET', `/compare/${baseSha}...${headSha}?per_page=1`)).status;
    },
    async record(sha, above) {
      const made = await call('POST', '/deployments', {
        ref: sha,
        environment: ENVIRONMENT,
        // The commit itself, never merged with main; the job's own needs are its checks.
        auto_merge: false,
        required_contexts: [],
        description: above ? 'rollback on purpose' : 'release of main',
        payload: above ? { above } : {},
      });
      if (made.sha !== sha || !Number.isInteger(made.id)) {
        throw new ReleaseError('GitHub did not note this commit as the release');
      }
      return made.id;
    },
    async end(id, state) {
      await call('POST', `/deployments/${id}/statuses`, { state, auto_inactive: false });
    },
  };
}

/** Runs one command; resolves to the exit code. */
export async function runRelease(argv, options = {}) {
  const { env = process.env, log = console.log } = options;
  const output = options.output ?? ((line) => appendFileSync(env.GITHUB_OUTPUT, `${line}\n`));
  const [command, ...rest] = argv;
  if (!['ask', 'record', 'end'].includes(command) || rest.length > 0) {
    log('usage: node tools/deploy/release.mjs ask|record|end');
    return 2;
  }
  try {
    for (const name of ['GITHUB_TOKEN', 'GITHUB_REPOSITORY', 'GITHUB_SHA', 'GITHUB_API_URL']) {
      if (!env[name]) throw new ReleaseError(`${name} is not set`);
    }
    const api = github({ env, fetch: options.fetch, pauseMs: options.pauseMs });
    const sha = env.GITHUB_SHA;
    if (command === 'end') {
      if (!/^\d+$/.test(env.DEPLOYMENT_ID ?? '')) throw new ReleaseError('DEPLOYMENT_ID is no id');
      await api.end(env.DEPLOYMENT_ID, env.JOB_STATUS === 'success' ? 'success' : 'failure');
      return 0;
    }
    const rollbackTo = (env.ROLLBACK_TO ?? '').trim();
    const live = await api.live();
    const { go, why, above } = await decide({
      sha,
      live,
      rollbackTo,
      compare: api.compare,
    });
    if (go) log(`release: ${sha} may go live: ${why}`);
    else {
      const ended = await api.ended(live.id);
      const doubt = `; the release of ${live.sha} ${ended ? `ended with ${ended}` : 'has not said how it ended'}, so it may not be live: run its job deploy again`;
      log(
        `::${ended === 'success' ? 'notice' : 'warning'}::release: ${sha} does not go live: ${why}${ended === 'success' ? '' : doubt}`,
      );
    }
    if (command === 'ask') {
      output(`go=${go}`);
      output(`overtaken=${!go}`);
      return 0;
    }
    if (!go) throw new ReleaseError('overtaken since the job began');
    output(`id=${await api.record(sha, above)}`);
    return 0;
  } catch (e) {
    if (!(e instanceof ReleaseError)) throw e;
    log(`::error::release: ${e.message}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await runRelease(process.argv.slice(2));
}
