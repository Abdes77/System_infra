// Track T13F, planner's check of the AI step's format, feature key and task (T13FS01; design part
// 13, 2.33 and 4.6; Q13.81, Q13.82). Run with `pnpm exec tsx autobuild/checks/t13f-format.mjs`.
// With `--runner` it also checks what T13FS02b adds: the five run error codes, each with its text
// in the catalog namespace `workflows.errors`. Not product code; builders never edit it.
import { readFileSync } from 'node:fs';

const bad = [];
const ok = (cond, message) => {
  if (!cond) bad.push(message);
};

const wf = await import('../../packages/workflow/src/index.ts');
await import('../../packages/workflow/src/steps/index.ts');
const { FEATURES } = await import('../../packages/config/src/features.ts');
const tasks = await import('../../packages/server/src/ai/tasks.ts');

// Q13.81: the feature key and the task.
const feature = FEATURES.find((f) => f.key === 'workflows.ai');
ok(feature, 'FEATURES has no workflows.ai');
ok(
  feature?.description === 'The AI step in workflows; off unless granted',
  `workflows.ai has the description "${feature?.description}", not the one of design 4.6`,
);
ok(tasks.AI_TASKS.includes('workflow.step'), 'AI_TASKS lacks workflow.step');
ok(tasks.AI_TASKS.includes('chat'), 'AI_TASKS lost chat');
const row = tasks.AI_TASK_SETTINGS['workflow.step'];
ok(
  row && row.model === 'default' && row.effort === 'high' && row.maxOutputTokens === 1024 && row.evidence === undefined,
  `AI_TASK_SETTINGS['workflow.step'] is ${JSON.stringify(row)}, not { model: 'default', effort: 'high', maxOutputTokens: 1024 }`,
);

// Q13.82: the step type.
const def = wf.stepTypes().find((d) => d.type === 'ai');
ok(def, 'stepTypes() has no type ai');
ok(wf.AI_STEP_LIMITS?.inputChars > 0 && wf.AI_STEP_LIMITS?.defaultMaxChars === 2000 && wf.AI_STEP_LIMITS?.maxChars === 4000,
  `AI_STEP_LIMITS is ${JSON.stringify(wf.AI_STEP_LIMITS)}`);
ok(typeof wf.aiStepOutputSchema?.safeParse === 'function', '@erp/workflow does not export aiStepOutputSchema');
if (wf.aiStepOutputSchema) {
  ok(wf.aiStepOutputSchema.safeParse({ kind: 'choice', options: ['a'] }).success, 'aiStepOutputSchema refuses a choice');
  ok(!wf.aiStepOutputSchema.safeParse({ kind: 'choice', options: [] }).success, 'aiStepOutputSchema accepts no options');
}
if (def) {
  ok(def.feature === 'workflows.ai', `the ai step names the feature ${def.feature}`);
  const ID = '00000000-0000-4000-8000-000000000001';
  const NEXT = '00000000-0000-4000-8000-000000000002';
  const base = { id: ID, type: 'ai', instruction: { en: 'Classify: {{ name }}' }, saveAs: 'category' };
  const choice = (options) => ({ ...base, output: { kind: 'choice', options } });
  const accepts = (step, label) => ok(def.schema.safeParse(step).success, `the schema refuses ${label}`);
  const refuses = (step, label) => ok(!def.schema.safeParse(step).success, `the schema accepts ${label}`);
  const opts = (n, len = 5) => Array.from({ length: n }, (_, i) => `${String(i).padStart(len, 'o')}`);

  accepts(choice(['Hot', 'Cold']), 'a choice of two options');
  accepts({ ...choice(['Hot']), next: NEXT }, 'a choice of one option with next');
  accepts(choice(opts(20)), 'a choice of 20 options');
  accepts(choice(['x'.repeat(80)]), 'an option of 80 characters');
  refuses(choice([]), 'a choice without options');
  refuses(choice(opts(21)), 'a choice of 21 options');
  refuses(choice(['x'.repeat(81)]), 'an option of 81 characters');
  refuses(choice(['']), 'an empty option');
  refuses(choice(['Hot', 'Hot']), 'two equal options');
  accepts({ ...base, output: { kind: 'text' } }, 'a text without maxChars');
  accepts({ ...base, output: { kind: 'text', maxChars: 1 } }, 'maxChars 1');
  accepts({ ...base, output: { kind: 'text', maxChars: 4000 } }, 'maxChars 4000');
  refuses({ ...base, output: { kind: 'text', maxChars: 0 } }, 'maxChars 0');
  refuses({ ...base, output: { kind: 'text', maxChars: 4001 } }, 'maxChars 4001');
  refuses({ ...base, output: { kind: 'text', maxChars: 2.5 } }, 'maxChars 2.5');
  accepts({ ...base, output: { kind: 'number' } }, 'a number');
  refuses({ ...base, output: { kind: 'number', options: ['a'] } }, 'a number with options');
  refuses({ ...base, output: { kind: 'date' } }, 'an output kind date');
  refuses({ ...choice(['a']), saveAs: 'Bad Name' }, 'saveAs "Bad Name"');
  refuses({ ...choice(['a']), saveAs: undefined }, 'a step without saveAs');
  refuses({ ...choice(['a']), tools: [] }, 'an unknown member');

  const step = choice(['Hot', 'Cold']);
  const declared = def.declares?.(step);
  ok(
    JSON.stringify(declared) ===
      JSON.stringify({ name: 'category', kind: 'outputs', outputs: [{ name: 'answer', type: 'text' }], from: ID }),
    `declares(choice) is ${JSON.stringify(declared)}`,
  );
  const num = def.declares?.({ ...base, output: { kind: 'number' } });
  ok(num?.outputs?.[0]?.type === 'number', `declares(number) gives ${JSON.stringify(num)}`);
  const txt = def.declares?.({ ...base, output: { kind: 'text' } });
  ok(txt?.outputs?.[0]?.type === 'text', `declares(text) gives ${JSON.stringify(txt)}`);
  const tpl = def.templates(step);
  ok(
    tpl.length === 1 && tpl[0].path === `steps.${ID}.instruction` && tpl[0].kind === 'template',
    `templates() is ${JSON.stringify(tpl)}`,
  );
  ok(def.refs(step).length === 0, 'refs() of the ai step is not empty');
  ok(def.formulas(step).length === 0, 'formulas() of the ai step is not empty');

  // treeIssues accepts a body with the step, and the step below sees `category.answer`.
  const body = {
    name: { en: 'AI example' },
    enabled: true,
    trigger: { kind: 'record', typeId: '10000000-0000-4000-8000-000000000001', on: ['created'] },
    runAs: { kind: 'trigger' },
    start: ID,
    steps: [
      { ...step, next: NEXT },
      {
        id: NEXT,
        type: 'email',
        to: [{ formula: 'trigger_user.email' }],
        subject: { en: 'Lead {{ category.answer }}' },
        body: { en: 'It is {{ category.answer }}' },
      },
    ],
  };
  const issues = wf.treeIssues(body);
  ok(issues.length === 0, `treeIssues of a body with the ai step: ${JSON.stringify(issues)}`);
  const scope = wf.scopeAt(body, NEXT);
  ok(
    scope.some((e) => e.name === 'category' && e.kind === 'outputs' && e.from === ID),
    `the step below does not see category: ${JSON.stringify(scope)}`,
  );
  const units = wf.workflowFeatureUnits(body);
  ok(units.includes('workflows.ai'), `workflowFeatureUnits lacks workflows.ai: ${JSON.stringify(units)}`);
}

if (process.argv.includes('--runner')) {
  const { RUN_ERROR_CODES } = await import('../../packages/server/src/workflows/codes.ts');
  const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
  for (const code of ['ai_declined', 'ai_invalid_output', 'ai_unavailable_route', 'ai_daily_limit', 'ai_request_refused', 'too_large']) {
    ok(RUN_ERROR_CODES.includes(code), `RUN_ERROR_CODES lacks ${code}`);
    ok(typeof en.workflows?.errors?.[code] === 'string', `workflows.errors.${code} has no text in en.json`);
  }
}

if (bad.length) {
  console.error(`t13f-format: ${bad.length} problem(s)`);
  for (const m of bad) console.error(`- ${m}`);
  process.exit(1);
}
console.log('t13f-format: ok');
