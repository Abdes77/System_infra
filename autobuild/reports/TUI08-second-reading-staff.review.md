# Review of the second reading's repairs, staff pages (commit e4f38d555)

Items M2, S3, S4, S5 and "Joined text" of the second reading are done as the commit says. Four faults were found and repaired, and eleven cases were added for them and for claims that no test proved. One thing is open that the coordinator asked for: the browser journey was never measured on a calm machine, and it did not stay under 30 s.

## Found and repaired

1. **SHOULD. "This already applies here" could be false** (`apps/admin/src/routes/setting-presets/value-form.tsx`). The drawer compared an untouched value with the row it was opened with. Where a colleague had stored another value since, staff read that the built-in value applies while the colleague's did. Before the commit that save would have stored what they saw. Now the preset is read again before "nothing was saved" is said; a value that differs is told as "someone else changed this", and the next save sends what stands in the drawer. If that read fails, the old sentence is still said.
2. **MINOR. A second click on "Set today's built-in value" stayed remembered.** After a double click whose save was refused, a later untouched save stored the built-in value without the button. The mark now lasts for one click only.
3. **SHOULD. "Extend the trial" did not say what was wrong with typed days** (`apps/admin/src/views/tenants/extend-trial.tsx`). With `7.5`, `a week` or a number too large, the dialog only said "Type the days to add". The field is now marked, with the catalog's existing texts.
4. **MINOR. The reason why the button is off was not read out.** The button takes no focus while it is off. The line about the new end is now `role="status"`.

## 1. "Nothing changed, so nothing is sent"

- Changed but judged equal, and believed saved: not found. The comparison is of the text as typed, so spaces, `030` and `30`, or limits in another order count as a change and are sent. Every untouched save says "Nothing was saved" and leaves the drawer open. A date typed in part is refused (`badInput`).
- Setting values are compared as values: `1.0` is `1`; an empty text and null differ; the order of a list counts.
- An old offer without guards is still sent; an answer that was lost makes the form send again; after "stale" a typed value that equals the newest is still sent.
- Left as it is: an untouched save of a plan, policy or offer that a colleague changed since says "no field was changed" (true of the form) and no longer shows the colleague's values, as `stale` did before.
- Left as it is: "Change" on a limit row (plan, or customer) with the same number is still sent. The commit did not claim otherwise.

## 2. `useSameStaff`, every write of the pages

| Write | Where | Asked last |
|---|---|---|
| `plans.save` | `plans/plan-form.tsx` | yes |
| `plans.setFeature` | `plans/page.tsx` | yes |
| `plans.setLimit` (add, change, remove) | `plans/plan-limits.tsx` | yes |
| `billingPolicies.save` | `billing-policies/form.tsx` | yes |
| `trials.offers.save`, `trials.offers.end` | `trials/offer-form.tsx`, `trials/page.tsx` | yes |
| `settingPresets.set`, `.remove`, `.assign` | `setting-presets/value-form.tsx`, `page.tsx`, `tenants/preset.tsx` | yes |
| `overrides.setPlan`, `.setFeature`, `.setLimit` | `tenants/plan.tsx` | yes |
| `overrides.setStage` | `tenants/stage-form.tsx` | yes |
| `trials.extend` | `tenants/extend-trial.tsx` | yes |
| limits report, usage | `limits/`, `tenants/usage.tsx` | no: only reads |
| `tenants.create`, `.close`, `.delete`, export | `tenants/create.tsx`, `overview.tsx` | no: older than the track, unchanged by it |
| `support.start`, with a typed reason | `tenants/members.tsx` | no: same; the one where a reason would be stored as another person's |
| `tenantConfig.*` | `tenants/config-source.ts` | no: older than the track |

- Slow answer: four clicks sent once. Failed answer: nothing sent, the typed text kept, the next save goes through. Shown on the rules form; the other forms use the same guards and were read.
- No time limit stands on `staff.me`: while it hangs the drawer stays busy, as with any call of this app.
- Race with the version check: plans, policies and offers send the version they were opened with, so nothing changes. The plan of a customer, its preset, its rules and "Extend" have no version on the server: they read, ask who is signed in, then write, so the gap in which a colleague's change is overwritten grew by one round trip. Not repaired; it needs an expected value in those procedures.

## 3. "Set today's built-in value"

Seen in Chromium at 1440 and 390 px. 44 px high at 390, no sideways scroll, outline style beside the one main button "Save". Reached with Shift+Tab from the field, pressed with Enter, focus back on "Set Desktop". Text in `en` and `ar-XB`. It only shows after a refused save, with the reason above it.

## 4. "Extend the trial", opened empty

- Focus starts in the days. Tab goes days, new end, reason, Cancel, and to the button once it is on. A date typed by keyboard works.
- Seen at 1440 and 390 px in both directions of reading.
- Earliest: later than the present end; one that has passed is refused by the server in words. Latest: none, in the dialog or the server (36,500 days gives 2126); the date is shown before it is sent.

## 5. The changed old tests

Read one by one in the diff. Each still tests its title: the typed change only makes the save go out. Two are weaker or different, both acceptable: the preset's `FORBIDDEN` case now checks that the permissions are asked again instead of the query's mark, and the policy case after "take the newest" changes another field so that the features are sent. In `e2e/admin/plans-billing.spec.ts` one step was added (7 days) and nothing dropped.

## 6. Time of `e2e/admin/plans-billing.spec.ts`: NOT under 30 s, and not measured calm

I waited for a calm machine for almost two hours; other work kept 55 to 90 % of the four cores busy. All four runs passed. "Cold" is with the admin app's Vite cache deleted.

| Run | Seconds | Cores idle during it |
|---|---|---|
| cold | 41.0 | not recorded (load 7 to 9) |
| cold | 36.4 | 0 to 23 % |
| warm | 34.5 | 1 to 12 % |
| cold | 38.2 | 1 to 42 % |

Cold cost 3.7 s more than warm in the pair run one after the other. Added to the 29.7 s measured warm before, that would be about 33 s cold on a calm machine: an estimate, not a measurement. The largest part is the first page (11 to 14 s). The step added by the commit is one `fill`.

## Planted faults

41 faults, one at a time, each run against the test file of its page, all undone. 35 were red at once (four of them take out the repairs above). Five stayed green and have a case now, which was seen red:

- policy form and offer form: the rule for a typed value that equals the newest after `stale`
- preset value: sent again after a save that could not be checked
- `useSameStaff`: forgetting the first person when the form closes
- `useSameStaff`: dropping a read that was under way (new file `apps/admin/test/same-staff.test.tsx`)

A sixth, `networkMode: 'always'`, went red only through a mistake in a case I was writing; it has a case of its own in the same new file. It shows as a time limit, because without it the check waits for the connection.

## Run and only read

- Run: the eight test files of these pages, 435 passed; `pnpm check` ok; biome and `tsc` of `apps/admin` ok; the journey four times; a temporary browser look, since removed.
- In the first run, with two workers on a loaded machine, two keyboard cases (`plans`, and one other file) hit their 5 s limit. Both files passed in every later run with one worker.
- Not run: `pnpm verify` (one run covers all steps later), `pnpm test:a11y`, the other browser specs.
- Only read: the server's procedures for trials and policies, and how a preset is resolved.
- No frozen contract file changed. Nothing was copied from elsewhere.
