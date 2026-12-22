// T16VS05 (Q16.7, KV1): the generated sequences are 5,000, seeded and reproducible, varied enough,
// and the reference and the generator stand apart from src. Runs the reference only.
// `node autobuild/checks/t16v-generated.mjs`
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bad, canon, code, finish, ok, pkg } from './t16v-lib.mjs';

for (const f of ['reference.ts', 'generate.ts', 'sequence.ts']) {
  const src = code(readFileSync(join(pkg, 'test', f), 'utf8'));
  ok(!/^\s*import\s+(?!type\b)/m.test(src) && !/\bimport\s*\(/.test(src) && !/^\s*export\s+(?!type\b)[^;]*\bfrom\s/m.test(src), `test/${f} may only use \`import type\` and \`export type ... from\``);
}
ok(/\bFraction\b/.test(readFileSync(join(pkg, 'test', 'reference.ts'), 'utf8')), 'test/reference.ts must compute with exact fractions (a Fraction type)');
const gt = code(readFileSync(join(pkg, 'test', 'generated.test.ts'), 'utf8'));
ok(/from\s+['"]\.\.\/src\/index\.ts['"]/.test(gt) && /from\s+['"]\.\/reference\.ts['"]/.test(gt), 'test/generated.test.ts must import the code from ../src/index.ts and the reference from ./reference.ts');
const code_ = await import(join(pkg, 'src', 'index.ts'));
const g = await import(join(pkg, 'test', 'generate.ts'));
const ref = await import(join(pkg, 'test', 'reference.ts'));
const seq = await import(join(pkg, 'test', 'sequence.ts'));
ok(g.GENERATED_COUNT === 5000, `GENERATED_COUNT is ${g.GENERATED_COUNT}; want 5000`);
ok(Number.isInteger(g.GENERATED_SEED), 'GENERATED_SEED must be an integer');
const a = g.generateSequences();
ok(Array.isArray(a) && a.length === 5000, `generateSequences() gave ${a?.length} sequences`);
ok(canon(a) === canon(g.generateSequences()), 'generateSequences() is not reproducible');

const n = { moves: 0, accepted: 0, reversals: 0, reversedRightAfter: 0, reversalRefused: 0, revaluationSeqs: 0, negativeSeqs: 0 };
let disagree = 0;
let invariant = 0;
const kinds = {};
const codes = {};
for (const s of a) {
  const run = seq.runSequence(s, { planMove: ref.refPlanMove, planReversal: ref.refPlanReversal });
  const mine = seq.runSequence(s, { planMove: code_.planMove, planReversal: code_.planReversal });
  if (canon(mine) !== canon(run) && disagree++ < 3) bad.push(`sequence ${a.indexOf(s)}: src and the reference disagree`);
  // Invariants on the code's run (Q16.7).
  let cur = { ...s.start };
  const states = [];
  s.steps.forEach((step, i) => {
    states.push(cur);
    const r = mine.results[i];
    if (!r || r.issues.length) return;
    const next = { ...cur, ...r.balances };
    for (const [k, b] of Object.entries(r.balances)) {
      const was = cur[k] ?? { qty: 0n, value: 0n, rate: null };
      const es = r.entries.filter((e) => `${e.warehouse}|${e.product}` === k);
      const dq = es.reduce((x, e) => x + e.qty, 0n);
      const dv = es.reduce((x, e) => x + e.value, 0n);
      if ((dq !== b.qty - was.qty || dv !== b.value - was.value) && invariant++ < 3) bad.push(`sequence ${a.indexOf(s)} step ${i} key ${k}: entries do not sum to the change`);
    }
    for (const [k, b] of Object.entries(next)) if (b.qty === 0n && b.value !== 0n && invariant++ < 3) bad.push(`sequence ${a.indexOf(s)} step ${i} key ${k}: quantity 0 with value ${b.value}`);
    if (step.op === 'reverse' && step.of === i - 1) {
      const moved = mine.results[i - 1];
      for (const k of Object.keys(moved?.balances ?? {})) {
        const was = states[i - 1][k] ?? { qty: 0n, value: 0n, rate: null };
        if ((next[k].qty !== was.qty || next[k].value !== was.value) && invariant++ < 3) bad.push(`sequence ${a.indexOf(s)} step ${i} key ${k}: the reversal right after its move did not restore it`);
      }
    }
    cur = next;
  });
  let reval = false;
  let negative = false;
  s.steps.forEach((step, i) => {
    const r = run.results[i];
    if (step.op === 'move') {
      n.moves += 1;
      for (const issue of r?.issues ?? []) codes[issue.code] = (codes[issue.code] ?? 0) + 1;
      if (r && r.issues.length === 0) {
        n.accepted += 1;
        kinds[step.move.kind] = (kinds[step.move.kind] ?? 0) + 1;
        if (r.entries.some((e) => e.type === 'revaluation')) reval = true;
        if (Object.values(r.balances).some((b) => b.qty < 0n)) negative = true;
      }
    } else if (r) {
      if (r.issues.length === 0) {
        n.reversals += 1;
        if (step.of === i - 1) n.reversedRightAfter += 1;
      } else n.reversalRefused += 1;
    }
  });
  if (reval) n.revaluationSeqs += 1;
  if (negative) n.negativeSeqs += 1;
}
ok(n.accepted >= n.moves * 0.5, `only ${n.accepted} of ${n.moves} moves have no issue; at least half`);
for (const k of ['receipt', 'issue', 'transfer', 'adjustment', 'count']) ok((kinds[k] ?? 0) >= 1000, `${kinds[k] ?? 0} accepted ${k} moves; at least 1000`);
for (const c of ['insufficient_stock', 'no_cost', 'quantity_required', 'quantity_positive', 'quantity_nonzero', 'counted_required', 'cost_required', 'same_warehouse', 'to_warehouse_required', 'out_of_range']) {
  ok((codes[c] ?? 0) >= 20, `issue ${c} appears ${codes[c] ?? 0} times; at least 20`);
}
ok(n.reversedRightAfter >= 1000, `${n.reversedRightAfter} reversals right after their move; at least 1000`);
ok(n.reversals - n.reversedRightAfter >= 300, `${n.reversals - n.reversedRightAfter} later reversals; at least 300`);
ok(n.reversalRefused >= 100, `${n.reversalRefused} refused reversals; at least 100`);
ok(n.revaluationSeqs >= 300, `${n.revaluationSeqs} sequences with a revaluation entry; at least 300`);
ok(n.negativeSeqs >= 500, `${n.negativeSeqs} sequences reaching negative stock; at least 500`);
ok(disagree === 0, `${disagree} sequences where src and the reference disagree`);
ok(invariant === 0, `${invariant} invariant failures on the code's run`);
finish(`generated ok (src agrees with the reference, invariants hold): seed ${g.GENERATED_SEED}, ${JSON.stringify(n)}, kinds ${JSON.stringify(kinds)}`);
