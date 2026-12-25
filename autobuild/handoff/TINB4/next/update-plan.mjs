// Brings autobuild/plan.json in line with the corrected briefs of TINB4S08g to TINB4S11.
// Run from the repository root, after main (44bf6a0d12) is merged in and between two steps:
//   node <path>/update-plan.mjs        then: node autobuild/ab.mjs replan
// It sets states instead of adding to them, so a second run changes nothing. It stops without
// writing when the plan or the tree is not what it expects.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const FILE = 'autobuild/plan.json';
const before = readFileSync(FILE, 'utf8');
const plan = JSON.parse(before);
const stop = (why) => {
  console.error(`update-plan: nothing written: ${why}`);
  process.exit(1);
};
const step = (id) => plan.steps.find((s) => s.id === id) ?? stop(`no step ${id}`);
const cmdOf = (c) => (typeof c === 'string' ? c : c.cmd);

const SCHEDULE = 'packages/server/test/schedule';
const FLOW = `${SCHEDULE}/calendars-flow.test.ts`;
const PROC = 'packages/server/test/procedures';
const STORAGE = 'packages/server/test/inbox/inbound-storage';
const RIGHTS = `${PROC}/inbox-unconfirmed-rights`;
const UNCONFIRMED = 'packages/server/test/inbox/leads/unconfirmed-facts.test.ts';
const SENDER = `${PROC}/inbox-sender.test.ts`;
const OPTIONS = `${PROC}/inbox-reply-options.test.ts`;
const ACCOUNTS = 'packages/server/test/jobs/accounts.test.ts';
const FROM_MAIN = [
  SENDER,
  OPTIONS,
  ACCOUNTS,
  'packages/server/test/export/export-secrets.test.ts',
  'packages/permissions/test/matrix/part-36-reply-options.test.ts',
];
const missing = [FLOW, UNCONFIRMED, ...FROM_MAIN].filter((f) => !existsSync(f));
if (missing.length) stop(`not in this tree (is main merged in?): ${missing.join(', ')}`);

/** Adds the test files to the step's `pnpm test` check that already runs `marker`. */
function addTests(s, marker, files) {
  const i = s.checks.findIndex((c) => {
    const words = cmdOf(c).split(' ');
    return cmdOf(c).startsWith('pnpm test ') && words.includes(marker);
  });
  if (i < 0) stop(`${s.id} has no test check with ${marker}`);
  const words = cmdOf(s.checks[i]).split(' ');
  const cmd = [...words, ...files.filter((f) => !words.includes(f))].join(' ');
  s.checks[i] = typeof s.checks[i] === 'string' ? cmd : { ...s.checks[i], cmd };
}
const protect = (s, files) => {
  s.protect.push(...files.filter((f) => !s.protect.includes(f)));
};
const free = (s, file) => {
  s.protect = s.protect.filter((f) => f !== file);
};

// TINB4S08g: the notice's text changes with the one test file that pins it.
const g = step('TINB4S08g');
if (g.protect.includes(SCHEDULE)) {
  const others = readdirSync(SCHEDULE).sort().map((f) => `${SCHEDULE}/${f}`).filter((f) => f !== FLOW);
  g.protect.splice(g.protect.indexOf(SCHEDULE), 1, ...others);
}
free(g, FLOW);
addTests(g, SCHEDULE, [ACCOUNTS]);

// TINB4S08j: made from S08g, between S08g and S09.
if (!plan.steps.some((s) => s.id === 'TINB4S08j')) {
  const text = JSON.stringify(g)
    .replaceAll('TINB4S08g', 'TINB4S08j')
    .replaceAll(STORAGE, RIGHTS);
  plan.steps.splice(plan.steps.indexOf(g) + 1, 0, JSON.parse(text));
}
const j = step('TINB4S08j');
j.title = '"Not confirmed" is told only to whom the messages are told';
j.why =
  'TEVL2-merge2-5 (chain E, 25 December 2026): one answer of the API and its contract; opus at high, because it decides what a caller may see; the review is of the first kind of COORDINATION.md section 13 (permissions): fable at high, on opus at high with a FABLE_OWED line while the account is over 70 percent.';
j.depends_on = ['TINB4S08g'];
j.review = { model: 'fable', effort: 'high' };
j.protect = j.protect.filter((f) => !f.startsWith(`${SCHEDULE}/`));
free(j, UNCONFIRMED); // one change of its setup (the brief says which)
protect(j, [SCHEDULE, `${STORAGE}.test.ts`, SENDER, OPTIONS]);
addTests(j, SCHEDULE, [SENDER, OPTIONS]);

// TINB4S09
const h = step('TINB4S09');
h.depends_on = ['TINB4S08j'];
h.review = { model: 'fable', effort: 'high' };
h.why =
  "Writing attacks against the track's code and repairing what they find is judgment; opus at high; its review is the independent whole-track review docs/REQUIREMENTS.md section 12 requires (permissions and tenant isolation), focused on the seams and on what had no independent review: fable at high, on opus at high with a FABLE_OWED line while the account is over 70 percent.";
addTests(h, 'packages/server/test/inbox', [
  `${PROC}/inbox-send-rights.test.ts`,
  `${RIGHTS}.test.ts`,
  ...FROM_MAIN,
]);
protect(h, [`${STORAGE}.test.ts`, `${RIGHTS}.test.ts`, UNCONFIRMED]);

// TINB4S10: the full verify is the builder's own run to its end (the check of the report's line
// `Verify: exit 0 in <n> s` stays); K1 and K2 run to their end outside `accept:run`; every review
// report of the brief is asked for, not only those up to S08d. No limit is raised.
const a = step('TINB4S10');
a.why =
  'Running and recording; opus at medium to diagnose a red suite; no review (as TINB3S11), because every reading but the full verify is a command the gate repeats, and isolation, merge and write code is protected here so a real defect becomes an open finding; the full pnpm verify is measured by one complete run of the builder on the final tree (report line), because it takes about 3,500 s on the merged main and no limit is raised (CHAIN_C.md differences 5 and 8, as TEVL2S08); K1 and K2 run by their own commands to their end (as TWS9S18).';
if (!a.checks.some((c) => cmdOf(c).includes("'^Verify: exit 0 in"))) stop('TINB4S10 has no check of the Verify line');
a.checks = a.checks.filter((c) => !/; pnpm verify; R=\$\?;/.test(cmdOf(c)));
const run = a.checks.findIndex((c) => cmdOf(c).startsWith('K4_STEP=TINB4S10 pnpm accept:run '));
if (run < 0) stop('TINB4S10 has no acceptance run');
a.checks[run].cmd = a.checks[run].cmd.replace('kpi:k1,kpi:k2,', '');
const own = [
  { cmd: 'pnpm kpi:k1 --gate', timeout_s: 900 },
  { cmd: 'pnpm kpi:k2 --gate', timeout_s: 1500 },
].filter((c) => !a.checks.some((x) => cmdOf(x) === c.cmd));
a.checks.splice(run, 0, ...own);
const LIST = '01 03 04 06 06b 06c 06d 07a 07b 08 08b 08c 08d 08e 08f 08g 08h 08i 08j 09';
const r = a.checks.findIndex((c) => /^for i in [0-9a-z ]+; do test -s autobuild\/reports\/TINB4S\$i/.test(cmdOf(c)));
if (r < 0) stop('TINB4S10 has no check of the review reports');
a.checks[r] = cmdOf(a.checks[r]).replace(/^for i in [0-9a-z ]+;/, `for i in ${LIST};`);

const after = `${JSON.stringify(plan, null, 2)}\n`;
if (after === before) console.log('update-plan: nothing to change');
else {
  writeFileSync(FILE, after);
  console.log(`update-plan: ${FILE} written`);
}
console.log(plan.steps.slice(-6).map((s) => `${s.id} <- ${s.depends_on} (review ${s.review ? `${s.review.model}/${s.review.effort}` : 'none'})`).join('\n'));
