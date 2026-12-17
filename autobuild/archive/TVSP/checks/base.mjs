// Track TVSP, planner's check helper: prints the commit the track's checks compare against:
// the plan commit (`autobuild: plan for erp-final-TVSP`); else the parent of the first step
// commit (`TVSPS01: …`), i.e. the tree as planned; else HEAD (no step committed yet, so HEAD is
// the planned tree and the working tree holds only the running step's changes).
import { execFileSync } from 'node:child_process';

const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
const first = (args) => git(args).split('\n').filter(Boolean)[0];
export function planBase() {
  const plan = first(['log', '--reverse', '--format=%H', '--grep=^autobuild: plan for erp-final-TVSP']);
  if (plan) return plan;
  const step = first(['log', '--reverse', '--format=%H', '--grep=^TVSPS[0-9][0-9]*[a-z]*: ']);
  return step ? first(['rev-parse', `${step}^`]) : first(['rev-parse', 'HEAD']);
}
if (import.meta.url === `file://${process.argv[1]}`) console.log(planBase());
