// K5: signup to a usable workspace. Runs the browser test e2e/signup.spec.ts (the whole signup
// With `--gate` the command exits 1 when the target is missed; without it, it exits 0 once measured.
// against the Stripe stand-in), reads the line `K5_RESULT {"signupMs":..,"provisionMs":..}` the
// test prints, writes autobuild/kpi.json and a row of docs/KPI_LOG.md, and exits 0 whether or not
// the target is met. It exits 1 and records nothing when the test fails or prints no result.
import { spawnSync } from 'node:child_process';
import { logRow } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export const SIGNUP_MAX_S = 60;
export const PROVISION_MAX_S = 5;
export const K5_SPEC = 'e2e/signup.spec.ts';
const MARKER = 'K5_RESULT ';

const seconds = (ms) => Math.round(ms / 10) / 100;

// The result line of the test's output as `{ signupMs, provisionMs }`, or null when there is none.
export function parseResult(output) {
  const line = output.split('\n').find((l) => l.includes(MARKER));
  if (!line) return null;
  try {
    const r = JSON.parse(line.slice(line.indexOf(MARKER) + MARKER.length));
    return Number.isFinite(r.signupMs) && Number.isFinite(r.provisionMs) ? r : null;
  } catch {
    return null;
  }
}

// The reading of one run: the value is the signup time in seconds.
export function k5Reading({ signupMs, provisionMs }) {
  const signupS = seconds(signupMs);
  const provisionS = seconds(provisionMs);
  const pass = signupS <= SIGNUP_MAX_S && provisionS <= PROVISION_MAX_S;
  return {
    value: signupS,
    pass,
    detail: `signup ${signupS} s end to end, provisioning ${provisionS} s (mock payment, e2e/signup.spec.ts)`,
    signupS,
    provisionS,
  };
}

export function measureK5(run = runSpec) {
  const output = run();
  const result = parseResult(output);
  if (!result) throw new Error('the signup test printed no K5_RESULT line');
  const reading = k5Reading(result);
  const { exitCode } = record('K5', {
    value: reading.value,
    pass: reading.pass,
    detail: reading.detail,
  });
  const date = new Date().toISOString().slice(0, 10);
  logRow(
    repoRoot,
    `| ${date} | ${process.env.K5_STEP || 'S066'} | K5 | signup ${reading.signupS} s; provisioning ${reading.provisionS} s | ${reading.pass ? 'target met' : 'target missed'}; mock payment; browser test ${K5_SPEC} |`,
  );
  return { ...reading, exitCode };
}

function runSpec() {
  const r = spawnSync('pnpm', ['test:e2e', K5_SPEC], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  process.stdout.write(r.stdout ?? '');
  process.stderr.write(r.stderr ?? '');
  if (r.status !== 0) throw new Error(`\`pnpm test:e2e ${K5_SPEC}\` failed (${r.status})`);
  return r.stdout ?? '';
}

if (isMain(import.meta.url)) {
  try {
    const r = measureK5();
    console.log(`K5: ${r.detail}; target ${r.pass ? 'met' : 'missed'}`);
    process.exitCode = r.exitCode;
  } catch (error) {
    console.error(`k5: ${error instanceof Error ? error.message : error}; no reading recorded`);
    process.exit(1);
  }
}
