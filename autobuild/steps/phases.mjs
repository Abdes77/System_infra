// The three phases every step gate of track TADS asks for, side by side instead of one after the other:
//   node autobuild/steps/phases.mjs
// Runs `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` unchanged, prints each output in full
// and exits non-zero when any of them does. Nothing is left out; measured here on four CPUs: 80 s in place of about 146 s.
import { spawn } from 'node:child_process';

const run = (phase) =>
  new Promise((resolve) => {
    const at = Date.now();
    let text = '';
    const child = spawn('node', ['tools/verify.mjs', '--only', phase], { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (d) => { text += d; });
    child.stderr.on('data', (d) => { text += d; });
    child.on('error', (e) => resolve({ phase, code: 1, text: `${text}\n${e.message}`, seconds: 0 }));
    child.on('close', (code) => resolve({ phase, code: code ?? 1, text, seconds: Math.round((Date.now() - at) / 1000) }));
  });

const results = await Promise.all(['typecheck', 'lint', 'check'].map(run));
for (const r of results) console.log(`===== ${r.phase}\n${r.text}`);
for (const r of results) console.log(`${r.phase}: exit ${r.code} in ${r.seconds} s`);
process.exit(results.every((r) => r.code === 0) ? 0 : 1);
