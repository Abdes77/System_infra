// Fails when the code knows an offer of the start values (docs/design/part-42.md 8, Q42.114): which
// offers there are and what they hold is data that staff change, so no branch, name or number of them
// stands in packages/*/src, apps/*/src or the migrations of the offers. They stand in
// tools/seed/start-values.mjs and nowhere else. Refused are:
//   1. the code of the offer without an end, as a string or a name (`start-free`, `start_free`,
//      `startFree`);
//   2. 'limited' where it stands for a plan: compared with, given to or listed for something that is
//      called a plan (`plan_key`, `planKey`, `plans`), or written into `platform.plans`;
//   3. 14 as the days of an offer or a trial: given to or compared with a name of days of one
//      (`trialDays`, `offer.days`, `days` itself in a file about them), or said as "14 days" on a line about one.
// What means something else and is not meant by these: 'limited' as the state of a mail, an
// advertisement, a payment account or an answer of the chat (no plan beside it); 14 days of the outbox,
// the command log, the watching of an experiment or the grace after a failed payment (names of their
// own: `COMMAND_LOG_DAYS`, `grace_days`); 14 days in a part that sells nothing of ours (`14 * DAY`).
// Comments and tests are not read.
import { finish, isTestPath, lineOf, read, rootFromArgs, sourceFiles } from './lib.mjs';

const root = rootFromArgs();
const SQL = /^packages\/db\/migrations\/platform\/(?:42|5998)[^/]*\.sql$/;
const CODE = /^(?:packages|apps)\/[^/]+\/src\/.*\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts|json)$/;

/** The text with its comments blanked, every other character where it was. */
function withoutComments(text, sql) {
  // A quoted text is matched first, so that what looks like a comment in one stays.
  const parts = sql
    ? /'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\//g
    : /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\[\s\S])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
  return text.replace(parts, (part) =>
    /^(?:--|\/\/|\/\*)/.test(part) ? part.replace(/[^\n]/g, ' ') : part,
  );
}

const Q = `["'\`]`;
// What stands between a name and a value it is compared with or given: `=`, `: string[] =`, `in (`,
// `.includes(`, and the items of a list before the one searched for.
const GIVEN = `\\s*(?::[^=;{}\\n]*=(?!=)|[!=]==?|<>|[:=]|(?:not\\s+)?in\\b|\\.(?:includes|has|get|indexOf)\\b|\\?\\?)?\\s*(?:new\\s+Set\\b)?\\s*[([]*\\s*(?:${Q}[\\w-]*${Q}\\s*[,|]\\s*)*`;
const PLAN_BEFORE = new RegExp(
  `(?:\\b\\w*plans?(?:_?keys?)?(?:\\.key)?${Q}?\\]?${GIVEN}|insert\\s+into\\s+platform\\.plans\\b[^;]*)${Q}$`,
  'i',
);
const PLAN_AFTER = new RegExp(`^${Q}\\s*(?:[!=]==?|<>|=)\\s*[\\w$.?]*plan`, 'i');
const DAYS_BEFORE =
  /(?:\b(?:days|\w*(?:trial|offer)\w*days\w*))["']?\s*(?:\?\?|[!=]==?|[<>]=?|[:=])\s*$/i;

/** How far back a value's name is looked for. */
const REACH = 400;
const PLAN = 'a plan of the start values';
const DAYS = 'the days of a start offer';
/** Each word with what it is, when what stands before and after it says so. */
const RULES = [
  [/start[-_]?free/gi, () => 'the code of a start offer'],
  [
    /(?<=["'`])limited(?=["'`])/g,
    (before, after) => (PLAN_BEFORE.test(before) || PLAN_AFTER.test(after) ? PLAN : null),
  ],
  [
    /\b14\b(?!\s*\*)/g,
    (before, _after, whole) =>
      DAYS_BEFORE.test(before) && /trial|offer/i.test(whole) ? DAYS : null,
  ],
  [
    /\b14[\s-]days?\b/gi,
    (before, after) =>
      /\b(?:trial|offer)[^\n;]*$/i.test(before) || /^[^\n;]*\b(?:trial|offer)/i.test(after)
        ? DAYS
        : null,
  ],
];

const files = sourceFiles(root).filter((f) => (SQL.test(f) || CODE.test(f)) && !isTestPath(f));
const errors = [];
for (const rel of files) {
  const whole = read(root, rel);
  if (!/start[-_]?free|limited|\b14\b/i.test(whole)) continue;
  const text = withoutComments(whole, rel.endsWith('.sql'));
  const found = new Map();
  for (const [word, judge] of RULES) {
    for (const m of text.matchAll(word)) {
      const end = m.index + m[0].length;
      const what = judge(
        text.slice(Math.max(0, m.index - REACH), m.index),
        text.slice(end, end + REACH),
        whole,
      );
      if (what) found.set(m.index, `${rel}:${lineOf(text, m.index)}: "${m[0]}" is ${what}`);
    }
  }
  errors.push(...found.values());
}
finish('offer-names', errors, `${files.length} files`);
