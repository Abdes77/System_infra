# TUI08S07b: formal review (24 December 2026)

Read: the brief, the whole step (`billing.tsx`, `billing-facts.tsx`, `stage-form.tsx`, `extend-trial.tsx`, the catalog texts, the tests, `overrides.spec.ts`), `overrides.ts`, `trials.ts` (`trialsExtend`), `billing-policies.ts`, `billing_state` (0641, 0645). The full `pnpm verify` was not run: the shared one covers all steps.

## Found and repaired (none lets a customer be shut by mistake)

1. Medium. With another billing policy chosen, the two day fields went on showing the old policy's numbers without a word. Nothing is sent for them, so the server stores the new policy's: shown 14, in force 60. The field now says "With the policy chosen this becomes 60, unless 14 is this customer's own number" (`daysMove`). The server does not say whose the number is, so the form cannot decide it. A number equal to the shown one cannot be kept in the same save: save the policy first, then the number.
2. Low. "Days to add: -12" and a past date asked "<name> becomes read-only now"; after "Make the change" the server refused. No question is asked now when the change holds a past date or a number below 0; the refusal stands at the field.
3. Low. The new end in "Extend the trial" said "Leave empty for no fixed date", which is untrue there (the button goes off). It has its own text (`endHelp`).
4. Tests: 46 of 68 removals turned no case red. `tenant-billing.test.tsx` went from 63 to 103 cases. Two were weak themselves: the time-zone case accepted "PM" as a zone, and two date cases could fail when a minute passed in between.

Two lines in `docs/DECISIONS.md`. No frozen contract file, `protect` path or `expect` of the browser spec was changed; nothing was copied from elsewhere.

## Parts taken out one by one

68 removals against the 63 cases plus the 3 of repairs 1 and 2: 22 red, 46 green. One of the 22 (the help of repair 1) was red through the minute fault, so it was repeated and is red by its own case. Cases were written for 39 of the 46, and each of these 39 is red now, as is the removal of repair 3. Among them: whose change a lost answer belongs to (person, reason, values), each field that tells a colleague's change, the policy back to the plan's, a stricter "days until shut", "Use the newest", the discard question, a customer who adds a card while the dialog is open.
The 7 left green:
- Four are second guards behind one that is tested: two `sending` checks in the stage form and one in the trial dialog (`useOnce` holds the second click), and `!later` in `send` (the button is off).
- One changes nothing that can be seen: the lock date after "arrived" (the stored date is the same instant).
- Two have no case: reading the customer's other data again after a refusal, in the stage form and in the trial dialog (the billing data itself was read just before).

## Compared with the server

- An untouched form sends nothing ("no field was changed"); an untouched "Extend the trial" needs a reason and adds 7 days to the old end.
- RUN: `stageAfter` and `stageToAsk` against the real `platform_api.billing_state` on a database of my own, 4,000 random customers and changes: 0 differences for open customers, 0 missed questions, 4 needless ones (own days equal to the policy's, as decided).
- Callers: `overrides.setStage` and `trials.extend` are called by these two files alone; `overrides.setGrace` has no screen any more and stays, as the brief says.

## RUN

- `e2e/admin/overrides.spec.ts`, ports free: 5 of 5 passed (310 s) BEFORE repairs 1 to 3; its three billing cases again on the final code: 3 of 3 (183 s). The first and the configuration case were not repeated.
- `tenant-billing.test.tsx`: 103 of 103. `apps/admin` + `packages/i18n`, one worker, machine under load: 578 of 580; the two others are 5 s time limits in `billing-policies.test.tsx` and `trials.test.tsx`, files this review did not touch. Each passed alone, once (43 of 43, 50 of 50).
- `set-stage.test.ts` and `trials.test.ts` of the server on my database: 22 of 22. `--only typecheck`, `--only lint`, `--only check`: ok.
- Real browser, faked API, 1440 and 390 px, English and ar-XB: tab (overdue, trial), stage form, question, trial dialog. No serious axe finding, no sideways scrolling, nothing outside the window, every control 44 px on the phone. This was before repair 3 (one help text). All servers stopped.

## Open (not repaired)

- **A fixed lock or shut date outlives the payment (server; READ, not run).** Nothing clears `grace_until` or `shut_until` when a customer pays. After "Extend by 7 days" and a payment, the next failed payment months later meets a past date: read-only at once, without a grace period. A fixed shut date in the past also shuts a trial the moment it ends. It was so before this step, but this form makes such dates. It needs a server step (clear them when the overdue payment is settled); until then staff empty the fields.
- The question uses the clock of the staff computer; a change that lands between the read and the send is overwritten (no version on the server). Both are recorded.
- Taste: "0" in "Days to add" fixes the present lock date; the dialog for a long-ended trial says "The new end is ..." for a past date until the server refuses it.
