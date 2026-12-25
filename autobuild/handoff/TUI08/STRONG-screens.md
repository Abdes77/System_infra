# TUI08 screens review (browser side), staged change on cc4631227

**Verdict: B** — may land after the three MUST items. Unit tests are green unmodified; 23 of 24 planted faults went red.

Paths are relative to the worktree `/tmp/claude-0/s/270679771557/scratchpad/wt-k1`.

## MUST

**M1. The kept sign-up values (offer code, plan key, seats) are not keyed by user (rule b).**
- Where: `apps/client/src/views/signup/rules.ts:53-70` (`readAsked`/`keepAsked`, one key `signup.asked`, no user in it); read at `apps/client/src/views/signup/signup.tsx:130`, written at `:228`.
- What happens: A opens `/signup?offer=CODE&plan=KEY`, submits, returns from a cancelled payment. In a second tab A signs out and B signs in (`signOut` clears only that tab's sessionStorage). B opens `/signup` or reloads `/signup?cancelled=1` in the first tab. The page finds a session, shows A's offer code in the field, and sends A's code and plan key with B's sign-up.
- The only drop is "nobody signed in" (`signup.tsx:163`), not "somebody else signed in".
- Shown by: code reading, plus `apps/client/test/signup-offer.test.tsx:683-699`, which passes with any session and never names a user.
- Repair: store the session's user id with the kept copy and drop it on mismatch, as `apps/client/src/views/billing/kept.ts:41-44` does. Add the two-user test.

**M2. "Set" on an unset preset value, saved untouched, stores the built-in default as a preset row (rule a).**
- Where: `apps/admin/src/routes/setting-presets/value-form.tsx:53` opens with `setting.default`; `FormDrawer` submits whether or not anything changed (`apps/admin/src/views/page-parts.tsx:461`).
- Shown by: a temporary test (empty preset, open "Set" on `rows`, press Save). It sent `settingPresets.set({preset:'plan:pro', module:'shell', key:'rows', value:10})`. The test file is restored.
- Effect: the default becomes a stored value for every workspace on the plan and no longer follows a later change of the built-in default.
- Repair: in `ValueForm.onSubmit`, when there is no row and the value equals what the form opened with, send nothing and say so (as `billingTab.issue.nothing` does). Add the test.

**M3. A card-less trial that ended and was closed shows a state the server is not in (rule f).**
- Where: `apps/client/src/views/billing/billing-page.tsx:540-541`. With `locked: true`, `pastDueSince: null`, `trialEndsAt` set, the page says "This workspace is locked because a payment has been overdue since . Pay to open it again." (empty date, wrong reason).
- A member who is not the billing user gets no "whom to ask" line: `:590` needs `pastDueSince` or `trial === 'ended'`, and `trialOf` answers null for state `shut`.
- Shown by: a temporary test with that status, which printed the sentence quoted above (file restored). The server answers `locked: stage === 'shut'` (`packages/server/src/procedures/billing.ts:118`). `apps/admin/src/views/tenants/billing-facts.tsx:56` (`stageAfter`) names this stage for an unpaid ended trial.
- No test covers it: `STATES` in `apps/client/test/billing-page.test.tsx:63-105` has `shut` only with `pastDueSince`.
- Repair: a sentence of its own for `locked && !pastDueSince && trialEndsAt` (new key in both locales), the payer line also for `locked`, and that state added to `STATES`.

## SHOULD

**S1. `/signup/done` invites a second sign-up after a payment.** `apps/client/src/views/signup/done.tsx:68,89`: when the first `signup.status` call fails, the page says "We could not check your signup. Go back and try again." with a link to `/signup`. The page is reached only after the payment page or the code, and the file's own comment says nothing may lead back from there. The guard only works once one answer has arrived (`succeeded`). `apps/client/test/signup-offer.test.tsx:807-818` asserts this text. Repair: with a `signupId` and no answer yet, offer "Try again" only.

**S2. Planted fault not red: `key={me.user.id}` on `Payment`.** Removing it at `apps/client/src/views/billing/billing-page.tsx:584` leaves `billing-page.test.tsx` and `billing-change.test.tsx` green (229 passed). In a locked workspace this key is the only thing that drops A's typed seats, preview and waiting terms for B (`apps/client/src/views/shell.tsx:169-181` is not keyed by user; `:190` is). Add a test.

**S3. Staff drawers send A's draft as B.** The staff shell is not keyed by staff id, and `staff.me` is not re-read. `stage-form.tsx:265`, `extend-trial.tsx:98` and `value-form.tsx:83` read and then write without checking who is signed in, including A's typed reason. This change added that check to `routes/credits/month.tsx` and `routes/upgrades/page.tsx`, and the customer side has it (`change-plan.tsx:321-328`). Repair: the same `staff.me` comparison before the write.

**S4. Untouched edit drawers still write.** Plan (`plan-form.tsx:125`), billing policy (`billing-policies/form.tsx:119`) and trial offer (`offer-form.tsx:126`) send the whole row when nothing changed. The values equal what was loaded. I did not verify whether the server then restamps `updatedAt`/`updatedBy`/version or writes an audit row. Repair: skip the call when `changedFields(...)` is empty.

**S5. "Extend trial" opens with 7 days filled in.** `apps/admin/src/views/tenants/extend-trial.tsx:16,47`. The server has no default for `until`. A reason must be typed and the new end is shown, so it is visible, but the number is the form's. Repair: start empty.

## NOTE

- **Old trial offers.** An untouched save of an offer without the guards gets the `TRIAL_DEFAULTS` guards stored by the server. The form says so (`trialsPage.guardsFilled`). The new-offer defaults come from the admin bundle's `@erp/config` (`trials/queries.ts:119`), so an older bundle sends older defaults.
- **Plan-existence messages.** `planRefused` and `planRefusedOffer` differ only for somebody who already holds a valid code (server `no_price` after the code opened the plan). Without a valid code, a missing, retired and non-public plan read the same. A wrong and an expired code both give "offer gone".
- **Money.** Shown only through `formatMoney` with digits from `@erp/money` (`packages/blocks/src/fields/format.ts:74-88`, `confirm-change.tsx:58`, `plan-cards.tsx:86`). Setting amounts are parsed with BigInt (`packages/ui/src/components/setting-field/draft.ts:150-190`). `1,000` is refused for EUR and KWD, `1.5` for JPY, `1.2345` for KWD, and negatives are left to the server's `min`.
- **Tax.** The tax sentence stands only in the confirm dialog, not at the plan cards.
- **Usage page.** A limit of 0 with 0 used reads "full" in the over tone (`settings/usage.tsx:98`). The trial guard `email.external: 0` makes this common.
- **Joined text.** `settings/usage.tsx:200` (`". "`), `module-settings/form.tsx:411,422` (`": "`), and the literal dash in `billing-facts.tsx:126,177` and `tenants/plan.tsx:442`.
- **Plan description language.** `plan-cards.tsx:55` falls from `ar-XB` straight to `en`, not to `ar`.
- **Payment page button.** `billing-page.tsx:382` is guarded by `isPending` only; two portal links are harmless.
- **Not mine.** While I worked, the worktree showed unstaged changes to `autobuild/kpi.json` and, at different moments, `packages/server/src/procedures/signup.ts`, `packages/server/src/billing/events.ts` and `packages/server/src/procedures/billing.ts`. I did not touch them. My own planted faults were live in shared files (`packages/blocks`, `packages/ui`, `packages/i18n`) for under a minute each.

## Rules checked with no finding

- **(a)** Plans, plan limits, billing policies, tenant plan tab, stage form (only changed fields; nothing changed is refused), preset assignment, customer change-plan (unchanged sends nothing), module settings (Save disabled until dirty), sign-up (seats 1 equals the server default; offer and plan sent only when set).
- **(b)** No localStorage in changed files. `kept.ts` and `billing-alert.tsx` are keyed by user. The confirm step checks the user before `billing.change`.
- **(d)** `literal-text`, `logical-css` and `design-colors` checks pass. `en.json` and `ar-XB.json` hold the same 3280 keys. 1461 literal `t()` keys in changed files resolve.
- **(e)** `imports`, `no-eval`, `feature-keys` and `layout` checks pass. No staff package is imported from `apps/client` or shared packages. `packages/blocks-staff` is unchanged.

## Planted faults

| # | Rule | File | Change | Test file | Result |
|---|---|---|---|---|---|
| 1 | a | `client/.../change-plan.tsx` | drop the "unchanged" return | `billing-change` | red (2) |
| 2 | b | `client/.../kept.ts` | ignore the other user's terms | `billing-page` | red (1) |
| 3 | b | `change-plan.tsx` | drop the user check before the change | `billing-change` | red (2) |
| 4 | c | `blocks/.../format.ts` | drop own fraction digits | `format-money` | red (4) |
| 5 | c/f | `change-plan.tsx` | do not send `dueNow` | `billing-change` | red (4) |
| 6 | f | `billing-page.tsx` | drop the `sending` guard in `pay` | `billing-change` | red (1) |
| 7 | f | `signup/rules.ts` | a gone offer goes straight to payment | `signup-offer` | red (2) |
| 9 | b | `client/src/api.ts` | sign-out keeps `signup.asked` | `billing-kept` | red (1); `signup-offer` alone stays green |
| 10 | a | `admin/.../stage-form.tsx` | send unchanged days | `tenant-billing` | red (18) |
| 11 | a | `admin/.../trials/queries.ts` | re-parse an untouched end | `trials` | red (2) |
| 12 | a | `admin/.../plans/queries.ts` | empty "most seats" becomes 0 | `plans` | red (2) |
| 13 | c | `ui/.../draft.ts` | read `1,000` as a decimal | `setting-field` | red (2) |
| 14 | e | `plan-pages/parts.tsx` | ignore the feature key | `plan-pages` | red (1) |
| 15 | f | `change-plan.tsx` | drop `networkMode: 'always'` | `billing-change` | red (1) |
| 16 | b | `billing-alert.tsx` | key without the user | `billing-kept` | red (1) |
| 17 | a | `module-settings/form.tsx` | Save enabled when not dirty | `module-settings` | red (21) |
| 18 | f | `admin/views/page-parts.tsx` | `useOnce` lets every click through | `page-parts`, `trials` | red (12) |
| 20 | f | `read-only-reason.ts` | drop the failed-payment reason | `read-only-banner` | red (6) |
| 23 | b | `billing-page.tsx` | drop `key={me.user.id}` | `billing-page`, `billing-change` | **NOT red** (S2) |
| 25 | a | `stage-form.tsx` | empty days become 0, not null | `tenant-billing` | red (1) |
| 26 | a | `plans/queries.ts` | `''` policy sent instead of null | `plans`, `plans-link` | red (2) |
| 27 | f | `billing-page.tsx` | hide a checkout refusal | `billing-page`, `billing-change` | red (13) |
| 28 | f | `change-plan.tsx` | drop the guard in `confirm` | `billing-change` | red (2) |
| 32 | d | `i18n/locales/ar-XB.json` | rename one key | `i18n.test` | red (2) |

## What I ran

- Baseline: `pnpm exec vitest run --project browser <32 changed test files of apps/client, apps/admin, packages/ui, packages/blocks>`. Result: 32 files passed, 1210 tests passed, 0 failed, 101 s. The browser project has no database global setup.
- Each fault: edit, run the named file(s), `git checkout -- <file>`. `git diff --stat` over apps, packages/ui, blocks, i18n, the contracts and e2e was empty at the end.
- Two temporary probe tests (M2, M3), appended and restored.
- Static checks: `design-colors`, `imports`, `no-eval`, `literal-text`, `logical-css`, `feature-keys`, `layout`, a locale key comparison and a `t()` key scan.

## What I read

- Client, in full: `views/billing/*`, `views/signup/*`, `views/settings/module-settings/*`, `views/settings/usage.tsx`, `views/plan-pages/*`, and the diffs of `api.ts`, `router.tsx`, `root.tsx`.
- Admin, in full: `routes/plans/{plan-form,plan-limits,limit-names,live-question,queries}`, `routes/trials/{offer-form,queries}`, `routes/billing-policies/{form,queries}`, `routes/setting-presets/*`, `views/page-parts.tsx`, `views/tenants/{stage-form,extend-trial,billing,billing-facts,preset}`, `tenants/plan.tsx` to line 470, and the router diff.
- Shared: `packages/ui` setting-field `draft.ts`, `types.ts`, `setting-field.tsx` to line 330, `meter.tsx`; the contract diffs.
- Server, only to judge the screens: `procedures/signup.ts:60-330`, `procedures/billing.ts:85-150`.

## What I did not look at or could not verify

- Not read: `routes/plans/page.tsx`, `routes/trials/page.tsx`, `routes/limits/*`, `tenants/{usage,detail}.tsx`, the rest of `tenants/plan.tsx` and `setting-field.tsx`, and most test bodies beyond their names.
- e2e specs: test names and the two small diffs only; none run. No browser run, so RTL layout, focus in a real browser and offline behaviour of queries are unverified.
- Server behaviour behind S4, whether Stripe amounts match `@erp/money` digits, and whether `signup.asked` survives in browsers that copy sessionStorage into a duplicated tab.
- `pnpm verify`, `kpi:*`, `test:e2e`: not run, as instructed.
