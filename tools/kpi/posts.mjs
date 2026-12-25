// `node tools/kpi/posts.mjs [--only KPO3] [--gate] [--seed <n>] [--documents <n>] [--plant <name>|all]
// [--record [--step <id>]]`: the KPIs of the posts on channels (docs/design/part-58.md, section 11). Plain
// Node, no database. Each KPI is a file of its own under `posts/` with `run(args)`, which prints its reading
// and answers with what stands against its gate, and `plantNames()`, its planted faults.
//
// Without `--only` all are measured. `--gate`: exit 1 when a KPI is not met or a planted fault is not found.
// `--plant`: the planted faults instead of the reading. `--record` writes autobuild/kpi.json and a row of
// docs/KPI_LOG.md; without it no file changes. `--seed` and `--documents` are for trying: neither is recorded.
import { isMain } from './lib.mjs';
import * as kpo3 from './posts/kpo3.mjs';

/** In the order of the number. */
export const KPIS = { KPO3: kpo3 };
const IDS = Object.keys(KPIS);

/** The options; anything unknown or contradictory throws. */
export function parseArgs(argv = process.argv.slice(2)) {
  const args = {
    kpis: IDS,
    isGate: false,
    isRecord: false,
    step: null,
    seed: null,
    documents: null,
    plant: null,
  };
  const rest = [...argv];
  const valueAfter = (name) => {
    const value = rest.shift();
    if (value === undefined || value.startsWith('--')) throw new Error(`${name} needs a value`);
    return value;
  };
  const numberAfter = (name, least) => {
    const value = valueAfter(name);
    if (!/^[0-9]{1,9}$/.test(value) || Number(value) < least) {
      throw new Error(`${name} takes a whole number from ${least}; got "${value}"`);
    }
    return Number(value);
  };
  while (rest.length > 0) {
    const name = rest.shift();
    if (name === '--gate') args.isGate = true;
    else if (name === '--record') args.isRecord = true;
    else if (name === '--step') args.step = valueAfter(name);
    else if (name === '--seed') args.seed = numberAfter(name, 0);
    else if (name === '--documents') args.documents = numberAfter(name, 1);
    else if (name === '--plant') args.plant = valueAfter(name);
    else if (name === '--only') {
      const only = valueAfter(name).split(',');
      const unknown = only.filter((id) => !Object.hasOwn(KPIS, id));
      if (unknown.length > 0)
        throw new Error(`--only takes ${IDS.join(', ')}; got "${unknown[0]}"`);
      args.kpis = IDS.filter((id) => only.includes(id));
    } else throw new Error(`unknown argument "${name}"`);
  }
  if (args.plant !== null && args.plant !== 'all') {
    const known = args.kpis.flatMap((id) => KPIS[id].plantNames());
    if (!known.includes(args.plant)) {
      throw new Error(`--plant takes all, ${known.join(', ')}; got "${args.plant}"`);
    }
  }
  if (args.step !== null && !args.isRecord) throw new Error('--step is of --record');
  if (args.isRecord && (args.plant !== null || args.seed !== null || args.documents !== null)) {
    throw new Error('--record is of the whole reading: not with --plant, --seed or --documents');
  }
  return args;
}

function main() {
  let args;
  try {
    args = parseArgs();
  } catch (error) {
    console.error(`posts: ${error.message}`);
    process.exit(2);
  }
  const problems = args.kpis.flatMap((id) => {
    const { plant } = args;
    const isOwn = plant === null || plant === 'all' || KPIS[id].plantNames().includes(plant);
    return isOwn ? KPIS[id].run(args) : [];
  });
  process.exitCode = args.isGate && problems.length > 0 ? 1 : 0;
}

if (isMain(import.meta.url)) main();
