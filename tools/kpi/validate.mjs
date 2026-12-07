// Checks autobuild/kpi.json. Flags: --has <id>, --pass <id>, --complete, --reported [id].
import { isMain, kpiIds, readKpi } from './lib.mjs';

const isNull = (entry) => entry.value === null || entry.value === undefined;

export function validate(args, kpi) {
  const errors = [];
  const entries = {};
  for (const id of kpiIds) {
    const entry = kpi[id];
    if (!entry || typeof entry !== 'object') {
      errors.push(`${id} is missing`);
      continue;
    }
    for (const key of ['value', 'target', 'pass']) {
      if (!(key in entry)) errors.push(`${id} has no ${key}`);
    }
    entries[id] = entry;
  }
  if (errors.length > 0) return errors;

  const known = (id) => {
    if (!kpiIds.includes(id)) errors.push(`${id} is not a KPI`);
    return kpiIds.includes(id);
  };
  // A null value is allowed only with the step that is not built (notBuilt: "<step id>").
  const reported = (id) => {
    if (isNull(entries[id]) && typeof entries[id].notBuilt !== 'string') {
      errors.push(`${id} has no value and no notBuilt`);
    }
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--complete') {
      for (const id of kpiIds) if (isNull(entries[id])) errors.push(`${id} has no value`);
    } else if (arg === '--has' || arg === '--pass') {
      const id = args[++i];
      if (id === undefined || !known(id)) {
        if (id === undefined) errors.push(`${arg} needs a KPI id`);
        continue;
      }
      if (isNull(entries[id])) errors.push(`${id} has no value`);
      else if (arg === '--pass' && entries[id].pass !== true) errors.push(`${id} does not pass`);
    } else if (arg === '--reported') {
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        i++;
        if (known(next)) reported(next);
      } else {
        for (const id of kpiIds) reported(id);
      }
    } else {
      errors.push(`unknown argument ${arg}`);
    }
  }
  return errors;
}

if (isMain(import.meta.url)) {
  const errors = validate(process.argv.slice(2), readKpi());
  if (errors.length > 0) {
    console.error(`validate: kpi.json failed:\n${errors.map((e) => `  ${e}`).join('\n')}`);
    process.exit(1);
  }
  console.log('validate: autobuild/kpi.json ok');
}
