STATUS: DONE

# TUI19S15c, two repairs before the documents

Whole verify: owed, run by bundle 16 on GitHub (order 1031)

## What changed

- `targets-view.tsx` no longer imports the staff API. `Read` has the field `refused`; `wave/page.tsx` sets it for the report and the customers, `control/index.tsx` for the customers to choose among in a taking back (the other place that draws `Stale`). What is drawn after FORBIDDEN and after another failed refresh is unchanged.
- `shell.test.tsx`: `advertising.read` has a case of its own with the exact list (the five entries everybody has, `/catalogue`, `/money`); a new case gives every permission but `jobs.manage` and finds no `/personal-switch`.
- `personal-switch.test.tsx`: the label test draws the real menu with every permission of the staff contract, checks that it holds every entry of `shell.tsx` and `care/nav.ts`, and compares all labels, including those with the number of open alerts.
- `waves-control.test.tsx`: a new case for the customers to choose among: kept with the line after a failure, taken away after a refusal.

## Done when

- `node autobuild/steps/tui19-checks.mjs views` on the seven folders: `19 views get everything by props`.
- Refusal and other failure in the targets list, red when the prop is dropped; points 2 and 3 red when the entry is out of the menu. Each tried and put back (`git diff --stat` afterwards showed only the changes above):

```
targets list: prop dropped          × takes the old answer away when a later read is refused, and says so (1 failed, 19 passed)
targets list: always refused        × says that a later read failed while the old answer stays (1 failed, 19 passed)
report: prop dropped                × takes the old answer away when a later read is refused, and says so (1 failed, 19 passed)
take-back list: prop dropped        × keeps the customers to choose among when a later read fails, and takes them away when it is refused (1 failed, 81 passed)
Money out of the menu               × offers our catalogue of businesses, then Money, both and nothing else, to a role that holds advertising.read
catalogue out of the menu           × the same case
personal switch out of care/nav.ts  × offers Personal changes to a role that holds jobs.manage, after Design and before Operations
                                    × personal switch page: its menu label holds no other entry’s label, and none holds it
```

- `pnpm test --project browser --project browser-isolated apps/admin apps/workspace packages/blocks-staff packages/i18n`: `Test Files 64 passed (64)`, `Tests 1747 passed (1747)`.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: each `verify: ok` (exit 0).
- `flock /tmp/erp-e2e.lock pnpm test:e2e e2e/a11y/staff-care.spec.ts e2e/a11y/workspace.spec.ts`: `2 passed`; 42.3 s of 52 and 15.4 s of 22.

No search for existing code: nothing here is generic (rule 14). No server left running.

## Closing block

Deviations: none
Plan changes needed: none
Browser seconds: staff-care 42.3 of 52, workspace 15.4 of 22
For the chain session: the whole verify is still owed to bundle 16 (order 1031); `autobuild/state.json` was already changed when this step began and was not touched.
