// The three phases every step gate of track TADS asks for, side by side instead of one after the other:
//   node autobuild/steps/phases.mjs                 typecheck, lint and check at once
//   node autobuild/steps/phases.mjs <test command>  that command beside typecheck, lint and check in turn, the layout
//                                                   `pnpm verify` itself uses on this machine (tools/verify-run.mjs)
// Runs `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` and the given command unchanged, prints
// each output in full and exits non-zero when any of them does. Nothing is left out.
import { spawn } from 'node:child_process';

const run = (name, cmd, args) =>
  new Promise((resolve) => {
    const at = Date.now();
    let text = '';
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (d) => { text += d; });
    child.stderr.on('data', (d) => { text += d; });
    child.on('error', (e) => resolve({ name, code: 1, text: `${text}\n${e.message}`, seconds: 0 }));
    child.on('close', (code) => resolve({ name, code: code ?? 1, text, seconds: Math.round((Date.now() - at) / 1000) }));
  });
const phase = (name) => run(name, 'node', ['tools/verify.mjs', '--only', name]);
const names = ['typecheck', 'lint', 'check'];
const inTurn = async () => { const out = []; for (const n of names) out.push(await phase(n)); return out; };

const command = process.argv.slice(2);
const results = command.length === 0
  ? await Promise.all(names.map(phase))
  : (await Promise.all([inTurn(), run(command.join(' '), command[0], command.slice(1))])).flat();
for (const r of results) console.log(`===== ${r.name}\n${r.text}`);
for (const r of results) console.log(`${r.name}: exit ${r.code} in ${r.seconds} s`);
process.exit(results.every((r) => r.code === 0) ? 0 : 1);
