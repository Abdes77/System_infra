// Track T13D, acceptance (T13DS10): K3, K5, K6 and K7 are not worse than at the start of the
// track, by verdict and by value; K1, K2, K4, KX1 and KX2 pass; K1 covers this track's two
// tables, four procedures and one job. Plain node. The start is autobuild/kpi.json of the
// track's first commit; the readings are this tree's. A K3 reading without a ready record index
// is "not measured" (value null, autobuild/CHAIN.md) and counts as no reading, never as worse.
// Timings are noisy, so a timing may be up to 1.5 times its start reading (and must pass);
// the shell may grow by at most 2 kB (the chat block is lazy; this track adds no screen).
import { atBase, bad, finish, ok, read } from './t13d-lib.mjs';

const start = JSON.parse(atBase('autobuild/kpi.json') ?? '{}');
const now = JSON.parse(read('autobuild/kpi.json'));
const show = (k) => `${JSON.stringify(k?.value)} (${k?.pass ? 'pass' : 'not pass'})`;
for (const id of ['K3', 'K5', 'K6', 'K7']) {
  const a = start[id];
  const b = now[id];
  console.log(`${id}: start ${show(a)}, now ${show(b)}`);
  if (!b) {
    bad.push(`${id}: no reading in autobuild/kpi.json`);
    continue;
  }
  if (id === 'K3' && b.value === null) continue;
  if (a?.pass === true) ok(b.pass === true, `${id} passed at the start and does not pass now`);
  if (a?.value === undefined || a.value === null) continue;
  if (id === 'K3' || id === 'K5') {
    ok(Number(b.value) <= 1.5 * Number(a.value), `${id}: ${b.value} is more than 1.5 x the start ${a.value}`);
  } else if (id === 'K6') {
    ok(Number(b.value?.shellKb) <= Number(a.value.shellKb) + 2, `K6: shell ${b.value?.shellKb} kB grew more than 2 kB over ${a.value.shellKb} kB`);
    ok(Number(b.value?.navP95Ms) <= 1.5 * Number(a.value.navP95Ms), `K6: navigation p95 ${b.value?.navP95Ms} ms is more than 1.5 x ${a.value.navP95Ms} ms`);
  } else if (id === 'K7') {
    ok(Number(b.value) >= Number(a.value), `K7: ${b.value} is below the start ${a.value}`);
  }
}
for (const id of ['K1', 'K2', 'K4', 'KX1', 'KX2']) {
  const k = now[id];
  console.log(`${id}: ${show(k)}`);
  ok(k?.pass === true, `${id} does not pass in autobuild/kpi.json`);
}
// K1's detail: "tenant tables covered N of N; tenant procedures covered N of N; tenant jobs covered N of N".
const counts = (detail) => {
  const out = {};
  for (const [, what, covered, all] of String(detail ?? '').matchAll(/tenant (tables|procedures|jobs) covered (\d+) of (\d+)/g)) {
    out[what] = { covered: Number(covered), all: Number(all) };
  }
  return out;
};
const before = counts(start.K1?.detail);
const after = counts(now.K1?.detail);
for (const [what, added] of [['tables', 2], ['procedures', 4], ['jobs', 1]]) {
  const b = before[what];
  const n = after[what];
  if (!n) {
    bad.push(`K1 detail names no "tenant ${what} covered N of N"`);
    continue;
  }
  ok(n.covered === n.all, `K1: tenant ${what} covered ${n.covered} of ${n.all}`);
  if (b) ok(n.all >= b.all + added, `K1: tenant ${what} ${n.all}, expected at least ${b.all} + ${added} of this track`);
}
finish('t13d kpi comparison');
