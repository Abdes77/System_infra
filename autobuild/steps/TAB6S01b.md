# TAB6S01b · Ten stories of sending, told before the job asks

## Outcome

Ten stories say what a company gets in its inbox while texts are tested, when things break as well (Q43.603, Q43.606). They are told to a *home*: whoever sends. This step tells them to a small reference home on the real engine and database, which shows that they can be kept, and to wrong homes, which shows that they catch something. TAB6S04b tells them to the real job and may not change them.

## Read

- `node autobuild/steps/tab6-needs.mjs tree` must exit 0 first
- autobuild/steps/TAB6-common.md; packages/server/src/experiments/kinds/{text,text-rules}.ts; packages/server/src/experiments/{arm.ts,guard-run.ts (`Arm`),open.ts}
- packages/server/src/adapters/email.ts (`sameKeyMeansSent`), email-provider.ts (the fake refuses a key with another payload); packages/server/src/jobs/billing-notice.ts; packages/server/test/billing/{advance-support.ts,advance-notices.test.ts} (companies, notices, the inbox)
- packages/server/test/experiments/{platform-tests.ts (`storedPlatformTest`),faulty-db.ts,priced-kinds.ts (`saveList`)}

## Owns

- packages/server/test/experiments/text-stories/** (new): `kit.ts` (companies, notices, tests, the inbox), `stories.ts`, `reference-home.ts`, `reference.test.ts`, `wrong-homes.test.ts`

## The stories

Each story: companies, what is open and in use, what happens, what lies in the inbox at the end (exact subject and the changed parts, worked out in the story from its own words, not by calling `emailText`), how many mails, and which units the test counts.

1. No test, nothing stored: the golden mails of TAB6S01a, for both kinds of notice.
2. A test 50/50 with 40 companies: each gets version `a` or `b` whole, never a mixture, as its row in `platform.experiment_units` says; both occur.
3. A company with three admins: all three get the same wording, one unit is counted.
4. Two notices of one group to one company, days apart: the same wording.
5. The job dies after the first of three mails and runs again: three mails in all, one wording.
6. The job dies after the first of three mails; the wording changes (the test ends and the other version is in use, then once more by a switch-off); it runs again: the first reader keeps the mail they have, the provider **answers 409** (`invalid_idempotent_request`) and that counts as sent; the two others get the new words; the notice ends as sent. The story counts the 409s it saw: at least one, else it fails.
7. The engine fails: the read of the open tests throws, hangs for longer than the guard waits, answers rubbish; `armFor` itself throws. The built-in words, sent within the guard's time, one mail each.
8. A company without the feature `experiments.core`, and no unit for it: while the test is `running` version `a`, which is what is in use, a stored wording as well as the built-in one; while it is `watching` the winner, which is in use then.
9. The version a company belongs to may not be given (a new limit of the staff, dropped, testing switched off, a return asked for): in `running` version `a`; in `watching` **also `a`, which is the wording before, not the one in use** (packages/experiment-rules/src/guard.ts, `wantedVersion`). `none`: the built-in words.
10. **Language**: a version without the mail's language: nobody of that language takes part, no unit on either side, and they get the words in use. Told through the step's helper with the languages `sv` and `en`, since every mail is English today. And the kinds `restricted`, `shut` and `closed` never ask the engine (counted), also for a closed company that the sweep mails itself.

## Interfaces

```ts
// stories.ts: used here with the reference home, by TAB6S04b with the real job
export interface SendingHome {
  /** One run for a claimed notice. `dieAfter`: the process dies after so many mails (the run rejects). */
  run(tenantId: string, notice: BillingNoticeRef, opts?: { dieAfter?: number; engine?: 'throws' | 'hangs' | 'rubbish' }): Promise<void>;
  /** The words one run would lay over, for a language no mail has yet (story 10). */
  words(input: { group: string; tenantId: string; lang: string }): Promise<Words | undefined>;
  /** How often this home asked the engine since the last call. */
  asked(): number;
}
export function tellTextStories(name: string, home: SendingHome): void;
```

- `reference-home.ts`: the shortest sender that keeps the rules, on the real `armFor`, `openTests`, `billingNoticeMessage` and `sendEmail`, with the keys of `billingNoticeMailKey`; it stays in the tests and is never imported by product code. It is no draft of the job: TAB6S04b does not copy it.
- What TAB6S04b will provide, so that the names fit: `wordsFor(input: { group: string; tenantId: string; lang: string }): Promise<Words | undefined>` in packages/server/src/experiments/kinds/text.ts ("never throws"), and the seam `words?: typeof wordsFor` in `SendBillingNoticeOptions`.

## Done when

- `reference.test.ts` passes: all ten stories told to the reference home
- `wrong-homes.test.ts` passes: homes that lose the third mail, send a second one, ask once per reader with a new unit each, mix two wordings, count a company that got the built-in words, wait for a hanging engine without end, take a 409 for a failure, take the words in use for `a` in `watching`, take words of the other group: each fails at least one story, and the test names which
- no story waits by the clock for longer than the guard's own 1.5 s; the folder runs in under 60 s
- `node autobuild/steps/tab6-checks.mjs phases` exits 0; the report has `Settled details:`

## For the reviewer

Would a job that loses a mail, sends two, mixes two wordings, or counts a company that got the built-in words pass these stories? Try three more wrong jobs than `wrong-homes.test.ts` has and name the story that catches each.

## Out of scope

- The job itself; KTB13.
