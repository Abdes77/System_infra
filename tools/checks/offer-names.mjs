// Fails when the code knows an offer of the start values (docs/design/part-42.md 8, Q42.114): which
// offers there are and what they hold is data that staff change, so no branch, name or number of them
// stands in packages/*/src, apps/*/src or the migrations of the offers. They stand in
// tools/seed/start-values.mjs and nowhere else. Refused are:
//   1. the code of the offer without an end, as a string or a name: `start-free`, `START_FREE`,
//      `startFree` (not `startFreeze`, not `restartFree`);
//   2. 'limited' where it stands for a plan: compared with, given to, listed for or switched on
//      something called a plan (`plan_key`, `planKey`, `plan.key`, `PLANS`), and in a statement of SQL
//      on the tables of plans and offers;
//   3. 14 as the days of an offer or a trial: given to or compared with a name of days of one
//      (`trialDays`, `offer.days`, and `days` alone in a file whose names speak of offers or trials), in a
//      statement of SQL on the offers, or said as "14 days" on a line about one.
// What means something else and is not meant by these: 'limited' as the state of a mail, an
// advertisement, a payment account or an answer of the chat (no plan beside it); 14 days of the outbox,
// the command log, the watching of an experiment or the grace after a failed payment (names of their
// own: `COMMAND_LOG_DAYS`, `grace_days`); 14 days in a part that sells nothing of ours (`14 * DAY`).
// An offer that a company makes to its own customers is another thing with the same word: give its days
// the name of what they are (`QUOTE_VALID_DAYS`). Comments and tests are not read.
// tools/checks/test/offer-names.test.ts holds what is found and what is let through, case by case.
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
const LISTED = `(?:${Q}[\\w-]*${Q}\\s*[,|]\\s*)*`;
// What stands between a name and a value it is compared with or given: `=`, `: string[] =`, `in (`,
// `.includes(`, and the items of a list before the one searched for.
const GIVEN = `\\s*(?::[^=;{}\\n]*=(?!=)|[!=]==?|<>|[:=]|(?:not\\s+)?in\\b|\\??\\.(?:includes|has|get|indexOf)\\b|\\?\\?|\\|\\|)?\\s*(?:new\\s+Set\\b)?\\s*[([]*\\s*${LISTED}`;
const A_PLAN = '\\b\\w*plans?(?:_?keys?)?(?:\\??\\.(?:plan_?)?key)?';
/** What stands before a word in quotes that is a plan. */
const PLAN_BEFORE = [
  new RegExp(`${A_PLAN}${Q}?\\]?${GIVEN}${Q}$`, 'i'),
  // `const plan = { key: '…'`, `plans: [{ name: …, key: '…'`
  new RegExp(
    `\\b\\w*plans?\\s*(?::[^={}]*=(?!=)|[:=])\\s*[([{\\s]*[^{}]*\\bkey\\s*:\\s*${Q}$`,
    'i',
  ),
  new RegExp(`\\bswitch\\s*\\(\\s*[^()]*plan[^()]*\\)\\s*\\{[\\s\\S]*\\bcase\\s*${Q}$`, 'i'),
];
/** What stands after one: `'…' === plan.key`, `['…', 'x'].includes(planKey)`. */
const PLAN_AFTER = [
  new RegExp(`^${Q}\\s*(?:[!=]==?|<>|=)\\s*[\\w$.?]*plan`, 'i'),
  new RegExp(
    `^${Q}(?:\\s*,\\s*${Q}[\\w-]*${Q})*\\s*,?\\s*\\][\\s)]*(?:as\\s+const\\s*\\)*\\s*)?\\??\\.(?:includes|has|indexOf)\\(\\s*[\\w$.?]*plan`,
    'i',
  ),
];
/** The statement of SQL the word stands in names a table or column of plans and offers. */
const SQL_OF_PLANS =
  /\b(?:platform\.(?:plans|plan_features|trial_offers)|plan_key(?!\s*:))\b[^;`]*$/i;
const SQL_OF_OFFERS = /\bplatform\.trial_offers\b[^;`]*$/i;

const DAYS_BEFORE =
  /\b(?:days|\w*(?:trial|offer)\w*days\w*)["']?\s*(?:\?\?|\|\||=>|[!=]==?|[<>]=?|[:=])\s*$/i;
const DAYS_AFTER =
  /^\s*(?:[!=]==?|[<>]=?)\s*(?:[\w$.?]*\.days\b|\w*(?:trial|offer)\w*days|days\b)/i;
/** A name or a word that speaks of an offer or a trial, no matter how it is written. */
const SPEAKS =
  /(?<![A-Za-z])(?:trial|offer)s?(?![a-z])|(?<=[a-z\d_])(?:Trial|Offer)s?(?![a-z])|(?<![A-Z])(?:TRIAL|OFFER)S?(?![A-Z])/;

/** How far around a value its name is looked for. */
const REACH = 600;
const PLAN = 'a plan of the start values';
const DAYS = 'the days of a start offer';
/** Each word with what it is, when what stands around it says so. */
const RULES = [
  [
    /(?<![A-Za-z])start[-_]?[fF]ree(?![a-z])|(?<![A-Z])Start[-_]?Free(?![a-z])|(?<![A-Z])START[-_]?FREE(?![A-Z])/g,
    () => 'the code of a start offer',
  ],
  [
    /(?<=["'`])limited(?=["'`])/g,
    (before, after) =>
      PLAN_BEFORE.some((one) => one.test(before)) ||
      PLAN_AFTER.some((one) => one.test(after)) ||
      SQL_OF_PLANS.test(before)
        ? PLAN
        : null,
  ],
  [
    /\b14\b(?!\s*\*)/g,
    (before, after, text) =>
      ((DAYS_BEFORE.test(before) || DAYS_AFTER.test(after)) && SPEAKS.test(text)) ||
      SQL_OF_OFFERS.test(before)
        ? DAYS
        : null,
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
      const before = text.slice(Math.max(0, m.index - REACH), m.index);
      const what = judge(before, text.slice(end, end + REACH), text);
      if (what) found.set(m.index, `${rel}:${lineOf(text, m.index)}: "${m[0]}" is ${what}`);
    }
  }
  errors.push(...found.values());
}
finish('offer-names', errors, `${files.length} files`);
