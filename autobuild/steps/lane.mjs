// The second lane of track TADS (autobuild/LANE_2.md). It writes plan.json and state.json where ab.mjs has no command for it, and nothing else:
//   node autobuild/steps/lane.mjs open <branch> <step>...   on the new branch, before `ab.mjs takeover`: plan.json gets that branch, and the named
//                                                           steps stand right after the last step that is done
//   node autobuild/steps/lane.mjs join <ref> <step>...      on the first lane, while its run is paused between two steps: the state of each named step is
//                                                           copied word for word from state.json of <ref>. Refuses when one of them is not done there
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const PLAN = 'autobuild/plan.json';
const STATE = 'autobuild/state.json';
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const fail = (text) => { console.error(`lane: ${text}`); process.exit(1); };
const git = (...a) => { const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); if (r.status !== 0) fail(r.stderr); return r.stdout; };

const [command, where, ...ids] = process.argv.slice(2);
if (!['open', 'join'].includes(command) || !where || ids.length === 0) fail('usage: lane.mjs open <branch> <step>... | join <ref> <step>...');
const plan = read(PLAN);
const state = read(STATE);
for (const id of ids) if (!plan.steps.some((s) => s.id === id)) fail(`${id} is not in the plan`);
const isDone = (s, id) => s.steps[id]?.status === 'done';

if (command === 'open') {
  if (git('rev-parse', '--abbrev-ref', 'HEAD').trim() !== where) fail(`check out ${where} first`);
  if (state.current) fail(`a step is under way (${state.current.id}): begin at a commit that closed a step`);
  const done = plan.steps.filter((s) => isDone(state, s.id));
  const lane = ids.map((id) => plan.steps.find((s) => s.id === id));
  const known = new Set(done.map((s) => s.id));
  for (const s of lane) {
    if (isDone(state, s.id)) fail(`${s.id} is done already`);
    for (const d of s.depends_on) if (!known.has(d)) fail(`${s.id} needs ${d}, which is neither done nor before it in the lane`);
    known.add(s.id);
  }
  plan.branch = where;
  plan.steps = [...done, ...lane, ...plan.steps.filter((s) => !known.has(s.id))];
  writeFileSync(PLAN, `${JSON.stringify(plan, null, 1)}\n`);
  console.log(`lane: ${ids.length} steps after the ${done.length} that are done; then: ab.mjs takeover, ab.mjs replan, ab.mjs start`);
} else {
  if (state.status !== 'paused' || state.current) fail('pause the run and let the step under way close first');
  const other = JSON.parse(git('show', `${where}:${STATE}`));
  for (const id of ids) {
    if (!isDone(other, id)) fail(`${id} is not done on ${where}`);
    if (isDone(state, id)) fail(`${id} is done here too: it was built twice`);
    state.steps[id] = other.steps[id];
  }
  writeFileSync(STATE, `${JSON.stringify(state, null, 2)}\n`);
  console.log(`lane: ${ids.length} steps of ${where} are done here too; then: ab.mjs replan, ab.mjs resume`);
}
