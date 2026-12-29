// Track TVSP2, planner's helpers for the run-report checks (not a builder file; protected in every step).
import { existsSync, readdirSync, readFileSync } from 'node:fs';

/** The whole-run logs `.tmp/tvsp2/<prefix>*.log`, as repository-relative paths. */
export function runLogs(prefix) {
  if (!existsSync('.tmp/tvsp2')) return [];
  return readdirSync('.tmp/tvsp2')
    .filter((x) => x.startsWith(prefix) && x.endsWith('.log'))
    .map((x) => `.tmp/tvsp2/${x}`);
}

/** What a run log says: clean start, ok seconds, test-phase seconds, typecheck seconds, tree id. */
export function readLog(path) {
  const text = readFileSync(path, 'utf8');
  const clean = text.indexOf('clean-db: erp_test rebuilt');
  const firstVerify = text.search(/^verify: /m);
  const last = (re) => [...text.matchAll(re)].map((x) => x[1]).at(-1);
  return {
    cleanFirst: clean >= 0 && (firstVerify < 0 || clean < firstVerify),
    ok: last(/^verify: ok in (\d+(?:\.\d+)?) s$/gm),
    test: last(/^verify: pnpm test ok in (\d+(?:\.\d+)?) s$/gm),
    typecheck: last(/^verify: pnpm typecheck ok in (\d+(?:\.\d+)?) s$/gm),
    tree: last(/^tree: ([0-9a-f]{40})$/gm),
  };
}
