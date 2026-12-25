# TAB6S04b · The job asks which words to send

## Outcome

The billing notices go out in the wording the test engine gives the company, the same for every reader and every repeat, and never late or lost when something goes wrong: then in the words in use if they can be read, else in the built-in ones (Q43.606).

## Read

- `node autobuild/steps/tab6-needs.mjs tree` must exit 0 first
- autobuild/steps/TAB6-common.md; packages/server/test/experiments/text-stories/** (the specification of this step)
- packages/server/src/jobs/billing-notice.ts, the call in packages/server/src/billing/advance-job.ts (~135)
- packages/server/src/experiments/{arm.ts,open.ts,kept.ts (`ReadOpts`),guard-run.ts (`Arm`),kinds/text.ts,kinds/text-rules.ts (`speaks`)}
- tools/checks/experiments-imports.mjs (`ALLOWED`); packages/server/test/isolation/jobs.test.ts, the case of `BILLING_NOTICE_JOB` (~272)

## Owns

- packages/server/src/experiments/kinds/text.ts (`wordsFor`); packages/server/src/jobs/billing-notice.ts; tools/checks/experiments-imports.mjs (one line with its reason)
- packages/server/test/isolation/jobs-texts.test.ts (new): the case with an open test; jobs.test.ts is unchanged
- vitest.config.ts: `job.test.ts` in `ALONE_FILES` (TAB6-common.md, "Tests that share the texts"); packages/server/test/experiments/text-stories/job.test.ts (new): `tellTextStories('billing.notice', …)` with a home that runs `sendBillingNotice`

## Do not change

- the files TAB6S01b made in packages/server/test/experiments/text-stories/ (they are the specification of this step); packages/server/test/experiments/text-cases/**; the existing cases of packages/server/test/billing/**; packages/server/test/isolation/jobs.test.ts

## How

- Q43.606, quoted: "The job asks `armFor({ kind: 'text', subject: <group>, unit: <tenant id>, act: 'send', tenantId })` once per run, before the first mail; the unit's row makes a second run use the same words. `fresh` is not used. A failure of the engine (database, an error) sends the built-in words: **a mail is never late or lost because of a test.** `none` sends the built-in words too, since they are not a version. A company without the feature `experiments.core` gets the words in use." How a failure is meant exactly stands in TAB6-common.md ("When something goes wrong") and in story 7: `armFor` answers the words in use when it cannot read the tests, and `wordsFor` sends them.
- The contract at eb3fc7780: `armFor` "never says no by an error", answers within 1,500 ms, throws a `TypeError` for a caller's mistake only, and "opens changes of its own: never call it inside an open transaction".
- **When**: in `sendBillingNotice`, after the recipients, the organization, the link and the date are known (so a notice nobody gets counts no company) and before the loop; for `trial_ending` and `payment_failed` only.
- **`wordsFor`**: reads the open tests (`openTests({ withinMs: … })`, the kept list the guard uses, so this costs nothing); when one of this kind and group has a version that does not `speaks(content, lang)`, or the words are not known to, `unit` is null: "this is decided before the draw (`unit: null`), so that no side loses companies the other keeps". A read that fails or is late counts as not known: `armFor` is asked all the same. Give that read at most 400 ms, because `armFor` may take 1,500. Then `armFor` with `facts: { group }` and the lower-case tenant id. It answers `arm.content.texts` when `arm.version` is not `none`, the content is a `TextContent` of this group and it is not empty; else undefined. Everything is caught, reported once a while (`throttledReport`, without words or names of companies) and ends at undefined, within 2,000 ms in all.
- Between the two reads a test may start or end: the worst is one company that is counted with a version whose other language is missing. Say so in the comment; it cannot happen while every mail is English.
- `words` goes into `billingNoticeMessage`. The key of a mail does not change: a mail that went out in other words is a repeat (`sameKeyMeansSent`, TAB6S04a).
- The import check: `[/^packages\/server\/src\/jobs\/billing-notice\.ts$/, 'asks which words a billing mail is sent in (TAB6); a job, no page']`.

## Done when

- `pnpm test packages/server/test/experiments/text-stories packages/server/test/experiments/text-cases` passes, all ten stories told to the real job
- `pnpm test packages/server/test/billing packages/server/test/email packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/jobs-texts.test.ts packages/server/test/isolation/experiments.test.ts` passes; jobs-texts.test.ts: with a test open, A's notice notes A's unit alone, and an event of A that names B's notice notes and sends nothing for B. It looks at the units of A and B alone. Version `a` of its test is the built-in words, and it stores no wording and no list: so it disturbs no file beside it (`kpi:k1` runs it beside the others in any case) and needs no entry in `ALONE_FILES`
- `pnpm kpi:billing --gate` exits 0 (KB3 as before)
- `node tools/checks/experiments-imports.mjs` and `node autobuild/steps/tab6-checks.mjs phases` exits 0; one full `pnpm verify` ends with exit 0 (TAB6-common.md)
- the report has `Verify:`, `KB3:` and `Settled details:`, with the seconds of `job.test.ts`

## For the reviewer

Follow one notice through a process that dies at every line of `sendBillingNotice`. Is there a way to two mails, none, or two wordings? Can `wordsFor` throw, hang, or let words of another group or a wrong shape into a mail? Is anything of the engine asked for the three other kinds?

## Out of scope

- Other mails; other languages of the mail (part 34).
