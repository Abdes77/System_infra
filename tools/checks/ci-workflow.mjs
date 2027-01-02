// The GitHub workflows are exactly the reviewed ones. Every file of .github/workflows is compared
// byte for byte with its copy in tools/checks/ci-workflow/; a missing file, any other entry there
// (a workflow that is not on the list too, with or without a copy), a folder that is a link and the old waiting place
// docs/ci are refused. A release and the check "verify" that pull
// requests wait for hang on these files, and YAML has too many ways to say a thing for a check that
// looks for known lines. So a wanted change is made in both files, and in the literal of
// tools/checks/test/ci-workflow/ci-workflow.test.ts, which holds every key of the copies beside the
// rules that say why they are right. Fixtures pass a folder holding
// workflows as the first argument; the copies are always the repository's.
// The step of job `deploy` that takes the North American project (docs/design/part-31.md 2.20) has
// its rules here, so they also hold when both files are changed together. It is optional; when there
// is one it rewrites the region first, comes after the EU's steps and runs only when this commit may
// go live (tools/deploy/release.mjs) and the project's secret is set. With it or without, the step of
// each client project and of the staff project compares the variables it pulled with its region
// (tools/deploy/region-env.mjs) between `vercel pull` and `vercel build`, so a project never runs as
// another region's and none holds the key ring of the queue. A job `deploy` that is not found, or that has no step for the EU's client
// project, is an error: the rules would otherwise be silent about a form they cannot read.
// The look at every database before a job that deploys runs foreign code (`checkLastLook`) has its rule here for
// the same reason.
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { finish, repoRoot } from './lib.mjs';

const root = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? repoRoot;
const live = '.github/workflows';
const copies = 'tools/checks/ci-workflow';
const names = ['ci.yml', 'generated-migrations.yml', 'finder-catalogue.yml', 'slow-tests.yml'];

const errors = [];

// The lines of one job of a workflow, without comments and empty lines; undefined when the job is
// not found in the form the reviewed copy has.
function jobLines(text, job) {
  const lines = text.split('\n').filter((l) => !/^\s*(#|$)/.test(l));
  const at = lines.indexOf(`  ${job}:`);
  if (at < 0) return undefined;
  const end = lines.findIndex((l, i) => i > at && /^ {0,2}\S/.test(l));
  return lines.slice(at + 1, end < 0 ? undefined : end);
}

// The steps of a job, each with its lines, and the lines of one key of a step.
const stepsOf = (job) => {
  const steps = [];
  for (const l of job) {
    if (/^ {6}- /.test(l)) steps.push([]);
    steps.at(-1)?.push(l.replace(/^ {6}- /, '        '));
  }
  return steps;
};
const blockOf = (step, key) => {
  const at = step.findIndex((l) => l.startsWith(`        ${key}:`));
  if (at < 0) return [];
  const end = step.findIndex((l, i) => i > at && /^ {0,8}\S/.test(l));
  return [
    step[at].slice(`        ${key}:`.length),
    ...step.slice(at + 1, end < 0 ? undefined : end),
  ].map((l) => l.trim());
};

// Every job that puts an app up, `deploy` or one of a region's own, looks at the databases once more
// before it runs a package outside the lockfile or deploys (finding C17 (c)): the step has the
// migrator's secrets, and what such a package left in the checkout would run with them. The step is compared whole: with another
// condition, a flag that ignores its failure or a secret less it would not hold the release.
const LOOK = {
  run: ['pnpm db:versions --gate'],
  if: ["steps.release.outputs.go == 'true'"],
  env: [
    'MIGRATOR_PLATFORM_DATABASE_URL: ${{ secrets.MIGRATOR_PLATFORM_DATABASE_URL }}',
    'MIGRATOR_TENANT_DATABASE_URL: ${{ secrets.MIGRATOR_PLATFORM_DATABASE_URL }}',
    'DATABASE_SECRET_KEYS: ${{ secrets.DATABASE_SECRET_KEYS }}',
  ],
};
// What fetches and runs a package that pnpm-lock.yaml does not hold. Flags may stand between a tool
// and its command. Of the installations by pnpm only `pnpm install --frozen-lockfile`, with nothing
// after it, is none of these; a download piped to a shell is one.
const FLAGS = String.raw`(?:\s+-\S+(?:\s+[^-\s]\S*)?)*\s+`;
const FOREIGN = new RegExp(
  [
    String.raw`\b(pnpm${FLAGS}(dlx|add|create)|pnpx|npx|bunx|corepack)\b`,
    String.raw`\b(npm${FLAGS}(exec|x|i|install|create|init)|yarn${FLAGS}(dlx|add|create))\b`,
    String.raw`\bpnpm${FLAGS}(install|i)(?![\w:-])(?!\s+--frozen-lockfile\s*$)`,
    String.raw`\b(curl|wget)\b.*\|\s*(sudo\s+)?(\S*\/)?(ba|da|z)?sh(?![\w-])`,
  ].join('|'),
);
function checkLastLook(text) {
  const jobs = text.split('\n').flatMap((l) => /^ {2}([\w-]+):\s*$/.exec(l)?.[1] ?? []);
  for (const job of new Set(jobs)) {
    const steps = stepsOf(jobLines(text, job) ?? []);
    // `vercel` alone deploys too: whatever is no pull and no build counts.
    const deploys = (l) => /\bvercel(@\S+)?(?!\S)(?!\s+(pull|build)\b)/.test(l);
    if (!steps.some((s) => blockOf(s, 'run').some(deploys))) continue;
    const first = steps.findIndex((s) =>
      blockOf(s, 'run').some((l) => FOREIGN.test(l) || deploys(l)),
    );
    const looks = steps.slice(0, first).some(
      (s) =>
        s.every((l) => /^ {8}(name|run|if|env):|^ {10}/.test(l)) &&
        Object.entries(LOOK).every(
          ([key, want]) =>
            blockOf(s, key)
              .filter((l) => l !== '')
              .join('\n') === want.join('\n'),
        ),
    );
    if (!looks) {
      errors.push(
        `${live}/ci.yml: job ${job} must run "${LOOK.run[0]}" before the first step that runs a package outside the lockfile or deploys, in a step of its own with "if: ${LOOK.if[0]}" and exactly the migrator's secrets in its env`,
      );
    }
  }
}

// Job `deploy`, the North American client project (docs/design/part-31.md 2.20): its secret is unset
// until the project exists, so the step may be missing, and must be skipped without the secret.
function checkNorthAmerica(deploy) {
  const found = `${live}/ci.yml`;
  if (!deploy) {
    errors.push(`${found}: no job deploy could be read, so its region rules cannot be checked`);
    return;
  }
  const project = 'VERCEL_CLIENT_NA_PROJECT_ID';
  const secret = (name) => new RegExp(`\\$\\{\\{\\s*(secrets|env)\\.${name}\\s*\\}\\}`);
  const steps = stepsOf(deploy);
  const takes = (step, name) => blockOf(step, 'env').some((l) => secret(name).test(l));
  const lastEu = ['VERCEL_CLIENT_PROJECT_ID', 'VERCEL_ADMIN_PROJECT_ID'].map((name) =>
    steps.findLastIndex((s) => takes(s, name)),
  );
  if (lastEu[0] < 0) {
    errors.push(
      `${found}: no step of job deploy could be read that takes VERCEL_CLIENT_PROJECT_ID, so its region rules cannot be checked`,
    );
  }
  // The comparison of a step with its region: after the pull that writes the variables, before the
  // build, and as a line of its own, so its exit code ends the step.
  const comparesRegion = (step, region, name) => {
    const command = `node tools/deploy/region-env.mjs --region ${region}`;
    const run = blockOf(step, 'run');
    const pull = run.findIndex((l) => /\bvercel(@\S+)?\s+pull\b/.test(l));
    const build = run.findIndex((l) => /\bvercel(@\S+)?\s+build\b/.test(l));
    const at = run.indexOf(command);
    if (pull >= 0 && at > pull && (build < 0 || at < build)) return;
    errors.push(
      `${found}: the step of job deploy that takes ${name} must run "${command}" between "vercel pull" and "vercel build"`,
    );
  };
  // The step that puts up what is built, and does nothing else, may stand alone: then the last build before it has to be
  // one of the same project, whose step compares.
  const builds = (step) =>
    blockOf(step, 'run').some((l) => /\bvercel(@\S+)?\s+(pull|build)\b/.test(l));
  const putsUp = (step) => {
    const run = blockOf(step, 'run').filter((l) => /\bvercel(@\S+)?\s/.test(l));
    return run.length > 0 && run.every((l) => /\bvercel(@\S+)?\s+deploy --prebuilt\b/.test(l));
  };
  for (const name of ['VERCEL_CLIENT_PROJECT_ID', 'VERCEL_ADMIN_PROJECT_ID']) {
    steps.forEach((s, i) => {
      if (!takes(s, name)) return;
      const built = steps.slice(0, i).findLast(builds);
      if (putsUp(s) && !builds(s) && built && takes(built, name)) return;
      comparesRegion(s, 'eu', name);
    });
  }
  const na = steps.flatMap((s, i) => (takes(s, project) ? [i] : []));
  if (na.length === 0) return;
  for (const i of na) comparesRegion(steps[i], 'na', project);

  // The region, read from packages/db/src/regions.ts so it is written once (a fixture has no copy).
  const regions = readFileSync(join(repoRoot, 'packages/db/src/regions.ts'), 'utf8');
  const region = /^ {2}na: \{.*\bhostingRegion: '([a-z]{3}[0-9])'/m.exec(regions)?.[1];
  if (!region) {
    errors.push('packages/db/src/regions.ts: REGIONS.na.hostingRegion could not be read');
    return;
  }
  const rewrite = `node tools/deploy/regions.mjs --region ${region}`;
  const condition = `steps.release.outputs.go == 'true' && env.${project} != ''`;
  const where = `${found}: the step of job deploy that takes ${project}`;
  // Without the job's own env the condition of the step is false for ever.
  const jobEnv = deploy.slice(
    0,
    deploy.findIndex((l) => /^ {4}steps:/.test(l)),
  );
  if (!jobEnv.some((l) => l.trim() === `${project}: \${{ secrets.${project} }}`)) {
    errors.push(
      `${found}: job deploy must have "${project}: \${{ secrets.${project} }}" in its env, which the "if:" of the North American step reads`,
    );
  }
  for (const i of na) {
    const run = blockOf(steps[i], 'run');
    const build = run.findIndex((l) => /\bvercel(@\S+)?\s+build\b/.test(l));
    const before = build < 0 ? run : run.slice(0, build);
    const rewrites = before.filter((l) => l.includes('tools/deploy/regions.mjs'));
    if (rewrites.length === 0 || rewrites.some((l) => l !== rewrite)) {
      errors.push(`${where} must run "${rewrite}" before "vercel build"`);
    }
    if (lastEu.some((eu) => eu < 0 || eu > i)) {
      errors.push(
        `${where} must come after the steps that deploy the EU client and admin apps (it rewrites the region of the checkout)`,
      );
    }
    if (blockOf(steps[i], 'if').join(' ').trim() !== condition) {
      errors.push(`${where} must have "if: ${condition}"`);
    }
  }
}

for (const folder of ['.github', live]) {
  if (existsSync(join(root, folder)) && !lstatSync(join(root, folder)).isDirectory()) {
    errors.push(`${folder} must be a plain folder, not a link`);
  }
}
const entries = existsSync(join(root, live))
  ? readdirSync(join(root, live), { withFileTypes: true })
  : [];
for (const name of names) {
  if (!entries.some((e) => e.name === name && e.isFile())) {
    errors.push(`${live}/${name} is missing, or is no plain file`);
    continue;
  }
  const have = readFileSync(join(root, live, name));
  if (name === 'ci.yml') {
    checkNorthAmerica(jobLines(have.toString('utf8'), 'deploy'));
    checkLastLook(have.toString('utf8'));
  }
  const want = readFileSync(join(repoRoot, copies, name));
  if (have.equals(want)) continue;
  const [a, b] = [have, want].map((x) => x.toString('latin1').split('\n'));
  const at = b.findIndex((l, i) => l !== a[i]);
  errors.push(
    `${live}/${name} differs from ${copies}/${name} at line ${(at < 0 ? b.length : at) + 1}; a wanted change is made in both files`,
  );
}
for (const { name } of entries) {
  if (!names.includes(name)) {
    errors.push(`${live}/${name} is not on the list (${names.join(', ')})`);
  }
}
if (existsSync(join(root, 'docs/ci'))) {
  errors.push(`docs/ci must not exist: the workflows are in ${live} only`);
}

finish('ci-workflow', errors, `${names.join(', ')} are the reviewed copies`);
