// Owner rule of 18 December 2026 (chain B): a step whose gate attempts run out only because
// `pnpm verify` ran past its time limit is closed with a note. This runs exactly the gate's
// commands (ab.mjs gateCommands): verify without the time limit, every other check with its own
// limit and the gate's one rerun; writes the gate result only if every command exits 0, with the
// verify wall time as the note. Usage: node autobuild/closegate.mjs (from the repository root).
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const plan = JSON.parse(fs.readFileSync('autobuild/plan.json', 'utf8'));
const s = JSON.parse(fs.readFileSync('autobuild/state.json', 'utf8'));
const c = s.current;
const key = `${c.id}.${c.phase}.${c.attempt}${c.phase === 'review' ? `.r${c.review_try}` : ''}`;
const step = plan.steps.find((x) => x.id === c.id);
const log = `autobuild/logs/${key}.log`;
fs.writeFileSync(log, `# closegate ${key} ${new Date().toISOString()} (owner rule 18 Dec: verify without the time limit)\n`);
const cmds = [];
if (!step.skip_verify) cmds.push({ cmd: plan.verify, timeout_s: 0, verify: true });
for (const k of step.checks) { const o = typeof k === 'string' ? { cmd: k } : k; cmds.push({ cmd: o.cmd, timeout_s: o.timeout_s || 600 }); }

const run = (k) => new Promise((resolve) => {
  fs.appendFileSync(log, `\n$ ${k.cmd}\n`);
  const fd = fs.openSync(log, 'a');
  const t0 = Date.now();
  const child = spawn(k.cmd, { shell: true, stdio: ['ignore', fd, fd], detached: true, env: { ...process.env, CI: 'true' } });
  let timedOut = false;
  const timer = k.timeout_s ? setTimeout(() => { timedOut = true; try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, k.timeout_s * 1000) : null;
  child.on('close', (code) => { if (timer) clearTimeout(timer); fs.closeSync(fd); resolve({ code: timedOut ? 124 : code, timedOut, seconds: Math.round((Date.now() - t0) / 1000) }); });
});

const t0 = Date.now();
let failed = null, verifySeconds = null;
const ran = [], flaky = [];
for (const k of cmds) {
  let r = await run(k);
  if (r.code !== 0 && !r.timedOut) { fs.appendFileSync(log, `\n# exit ${r.code}; once more\n`); r = await run(k); if (r.code === 0) flaky.push(k.cmd); }
  ran.push(k.cmd);
  if (k.verify) verifySeconds = r.seconds;
  fs.appendFileSync(log, `\n# ${k.cmd}: exit ${r.code} in ${r.seconds}s\n`);
  if (r.code !== 0) { failed = { cmd: k.cmd, code: r.code, summary: `"${k.cmd}" exited ${r.code}` }; break; }
}
const result = { key, ok: !failed, failed, ran, skipped: [], flaky, seconds: Math.round((Date.now() - t0) / 1000), log, note: failed ? `NOT closed: a command failed` : `closed by the owner rule of 18 Dec: verify exit 0 in ${verifySeconds}s, over the ${plan.verify_timeout_s}s gate limit` };
fs.appendFileSync(log, `\n# result ${JSON.stringify(result)}\n`);
if (!failed) fs.writeFileSync('autobuild/logs/gate.result.json', JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
