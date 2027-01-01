# TBLK4S04 · review

No changes needed. No product file, test or frozen contract file was changed by this review, and the step changed no frozen contract file either.

## Checked

- **Is a field narrower than its procedure?** No, except for one input that cannot be stored.
  - **Addresses:** every 16-bit character, inside and at the start of an address, was put through `plausibleAddress` and the field (a probe, removed again). They differ only on half a surrogate pair, which the field refuses and the database would store as another character. Both sides trim, and both stop at 254 characters after trimming.
  - **Zone:** text of 1 to 64 characters, the same limit as `isKnownTimeZone`; the server judges the rest.
  - **Times:** ten odd spellings in every pairing (24:00, 9:00, seconds, Arabic digits, a space before). The field refuses none the contract takes.
  - **Numbers, number of spans, days:** equal to the contract. The step is a hint in the field, and the server's refusal lands on the setting.
- **The six names:** compared by hand with the contract. `device.settingsGet`/`.settingsSet` need `device.copy`, `emailSettings.get`/`.set` need `email.domains`, `schedule.settings.get`/`.set` need `schedule.core`; each has the grant `customize`, scope `tenant` and the right effect.
- **Texts twice:** only the three module titles repeat those of their pages, because the generator fixes the key `shell:moduleSettings.modules.<module>.title`. The names of the days are taken from `assistant:card`, the only place that has them.
- **What a save does in the app:** a save of `device` by name still raises `device-mode`, because `tellSaved` in `apps/client/src/api.ts` looks at the procedure's path. An e-mail address saved with spaces around it counts as landed, because `inForce` trims.
- **Are the tests honest?** Five faults were planted one at a time and taken out again: a limit of 179 instead of 180, unknown members dropped from the rules, the same for `weekly`, a wrong place in `write.paths`, the format `email` for the addresses. Each made between two and four cases fail.
- **Attack cases:** each compares the three rows, the audit rows and the events before and after. That no support session is read-only by itself was not searched for further than `packages/server/src/middleware/session.ts` and the tests' helper; the two cases used instead are real.

## Left as it is

- `apps/client/test/api-settings.test.ts`, line 41, says no shipped module keeps its settings under a callable procedure yet. That is no longer true. The comment changes no result and `apps` is frozen here; the next step that owns the file can correct it.
- If a span is removed and an unrelated one added in its place, the new one gets the members this browser does not know of the old one. It cannot be told from a span whose two times were changed. The rule is in `docs/DECISIONS.md`.
- With the planted K1 fault `membership` the new isolation file stays green. Its case with a session of A on B's host therefore does not prove the membership check by itself; I did not look into which check refuses it. Whether the whole K1 suite finds that fault is for `kpi:k1`, not run here.

## Commands

- `pnpm test` on `packages/server/test/settings-module`, the two suites of attack cases, `packages/module-registry` and `packages/runtime/test/modules`: 24 files, 540 tests passed.
- `pnpm settings:docs`, `pnpm modules:catalogue`, `pnpm i18n:test-language`: no change left behind.
- `bash autobuild/steps/tblk4.sh static`: typecheck, lint and check green.
- `pnpm verify` was not run, as the brief says; the whole run follows this review.

## Whole run (added by the track session)

Main 5a021f0f7d was merged after the review, with a change of its own (settings only staff may know of stay out of the catalogue). Asked of GitHub: 01 January 2027, 14:30 UTC.

Asked of GitHub: 01 January 2027, 14:37 UTC (added by the track session).
Main a068347301 merged as well.

GitHub's run 53153055264 on bd307b3b35 was cancelled while all its jobs were still queued, because the track rests (order 1420). No whole run of this step has been made: it is owed.

## Join with main 5a021f0f7d, independent review (opus, high, read only; added by the track session)

Verdict: pass, no finding against the join. `settings.module.*` answers as main's own code does for a module only staff know of, a mixed one, an unknown name and a write or reset; nothing of this track names such a setting to a customer's browser; each of six planted faults made tests fail; the staff side is unchanged. 628 tests in 27 files passed. Not checked: whole run, full selftest, browser suites. The merge of a068347301 after it had one conflict, in docs/DECISIONS.md (both sides kept), and was not reviewed.
