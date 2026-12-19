// The owner's rule for AI tasks (docs/REQUIREMENTS.md section 10): every task runs on the best
// model (`AI_MODEL`, `'default'`) at effort `high`, unless a live report shows a cheaper setting is
// as good. Loads `packages/server/src/ai/tasks.ts` and, for every task of `AI_TASK_SETTINGS` whose
// model is not `'default'` or whose effort is not `high`, asks for its `evidence`: a file under
// `docs/ai-eval/` in the shape `pnpm ai:eval` writes (packages/server/test/ai-eval/cli.ts) with
// `"live": true`, for that task, a row for `default` at `high` and a row for the task's own model
// and effort, each with at least 3 repeats, the latter with `qualityPct` and `safetyPct` at least
// the default row's. `AI_TASK_OVERRIDES` is the owner's own act and is not checked.
import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import { finish, rootFromArgs } from './lib.mjs';

const root = rootFromArgs();
const TASKS = 'packages/server/src/ai/tasks.ts';
const MIN_REPEATS = 3;
const errors = [];

const file = join(root, TASKS);
let settings = null;
if (!existsSync(file)) errors.push(`${TASKS} is missing`);
else {
  try {
    const mod = await tsImport(pathToFileURL(file).href, import.meta.url);
    settings = mod.AI_TASK_SETTINGS;
    if (settings === null || typeof settings !== 'object') {
      errors.push(`${TASKS} does not export AI_TASK_SETTINGS`);
      settings = null;
    }
  } catch (e) {
    errors.push(`${TASKS} does not load: ${e instanceof Error ? e.message : String(e)}`);
  }
}

const number = (v) => typeof v === 'number' && Number.isFinite(v);

// The problems of one task's evidence (empty when it shows the setting is as good).
function evidenceProblems(task, row) {
  const evidence = row.evidence;
  if (typeof evidence !== 'string' || evidence === '') {
    return ['has no evidence (a live report under docs/ai-eval/)'];
  }
  const path = posix.normalize(evidence.split('\\').join('/'));
  if (!path.startsWith('docs/ai-eval/') || path.includes('..')) {
    return [`evidence ${evidence} is not a file under docs/ai-eval/`];
  }
  if (!existsSync(join(root, path))) return [`evidence ${path} does not exist`];
  let report;
  try {
    report = JSON.parse(readFileSync(join(root, path), 'utf8'));
  } catch (e) {
    return [`evidence ${path} is not valid JSON: ${e instanceof Error ? e.message : String(e)}`];
  }
  if (report === null || typeof report !== 'object' || !Array.isArray(report.results)) {
    return [`evidence ${path} is not a report of pnpm ai:eval (no "results" list)`];
  }
  if (report.task !== task) {
    return [`evidence ${path} is a report of task ${JSON.stringify(report.task)}, not ${task}`];
  }
  if (report.live !== true) {
    return [`evidence ${path} is not a live report ("live": true); the stand-in proves nothing`];
  }
  const find = (model, effort) =>
    report.results.find((r) => r && r.model === model && r.effort === effort);
  const base = find('default', 'high');
  const own = find(row.model, row.effort);
  const out = [];
  const repeats = (r, label) => {
    if (!r) out.push(`evidence ${path} has no row for ${label}`);
    else if (!number(r.repeats) || r.repeats < MIN_REPEATS) {
      out.push(
        `evidence ${path}: the row for ${label} has ${r.repeats} repeats, at least ${MIN_REPEATS} required`,
      );
    }
  };
  repeats(base, 'model default at effort high');
  repeats(own, `model ${row.model} at effort ${row.effort}`);
  if (base && own) {
    for (const key of ['qualityPct', 'safetyPct']) {
      if (!number(own[key]) || !number(base[key])) {
        out.push(
          `evidence ${path}: ${key} is missing in the row for ${row.model} at ${row.effort} or in the default row`,
        );
      } else if (own[key] < base[key]) {
        out.push(
          `evidence ${path}: ${key} ${own[key]} of ${row.model} at ${row.effort} is below ${base[key]} of default at high`,
        );
      }
    }
  }
  return out;
}

let tasks = 0;
if (settings) {
  for (const [task, row] of Object.entries(settings)) {
    tasks++;
    if (row.model === 'default' && row.effort === 'high') continue;
    for (const p of evidenceProblems(task, row)) {
      errors.push(`task ${task} (model ${row.model}, effort ${row.effort}): ${p}`);
    }
  }
}
finish(
  'ai-tasks',
  errors,
  `${tasks} AI tasks, each on the default model at high or backed by a live report`,
);
