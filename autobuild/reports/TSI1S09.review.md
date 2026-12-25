# Review of TSI1S09

Four problems found and fixed, none of them hiding anything in the repository today. No frozen file changed.

## Found and fixed

1. **Medium: a schedule could slip through under an alias.** `import { defineSchedule as every }` followed by `helper(every)`, `export { every }` or `const e = every` passed without a word, although the top of the check says that handing it on is an error. It is reported now. An alias counts only as a name of its file, so `list.every(...)` beside it is no longer taken for a schedule. Tests: "handed on under an alias", "exported under an alias", and `[1].every` in the accepted tree.
2. **Low: an unreadable `name:` fell back to `job:`.** `defineSchedule({ name: f(), job: 'a.b' })` was accounted for as `a.b`. The name decides at run time (`packages/jobs/src/registry.ts`), so this is now the error "cannot be read". `job:` is read only when there is no `name:`. Test added.
3. **Low: a shadowed constant was read as the exported one.** The parameter of a class method and a `const` inside a `switch` were not seen as local names, so the wrong name could be read. Both are now unreadable. Tests added.
4. **Low, hurts later steps: the test held the figures 9 and 23.** Every track that adds or removes a line of `exceptions.json` would have broken it. The expected figures now come from the list. This is not weaker: the check fails when list and code differ in either direction, and the test asks that both figures are above zero.

## The brief's question: what slips through

Tried on small trees with the check itself.

| Way | Result |
|---|---|
| Re-export `export { askModel } from` | reported |
| `export * from` the model file | the file is not reported; its users still name the function and are |
| Namespace import, `m.askModel()`, also `m?.askModel?.()` | reported |
| Dynamic name, `m['askModel']` | slips through; said at the top of the check |
| Schedule through a helper | reported as unreadable |
| `j['defineSchedule']` | slips through; covered by the same line at the top |

## Left as it is

- `j?.defineSchedule(...)` gives a second, superfluous error besides the right one. Nobody writes it, and it fails loudly.
- `docs/HOWTO.md`, "Make an automation improvable", which the error text names, does not exist yet: TSI1S14 writes it.

## Checked

- The list against the brief and FACTS.md: 9 files, 23 schedules, the reasons and `track: TSI5`. A plain text search also finds the names in `ai/tasks.ts`, `inbox/ai/prompt/build.ts` and ten files of `packages/ai-evals`; the parser sees them there only in comments or strings. I read the lines of two of these files (`run/runner.ts`, `ports.ts`), not of the others.
- `node tools/checks/automations-registered.mjs`: exit 0, `accounted for 9 files that ask a model and 23 schedules`.
- `node autobuild/steps/tsi1-checks.mjs tests tools/checks/test/automations-registered.test.ts`: 20 tests passed (15 before).
- `pnpm check:selftest`: `selftest ok: 198 fixtures of 38 checks`; the seven cases of this check fail as expected.
- `node autobuild/steps/tsi1-checks.mjs static`: typecheck, lint and check exit 0, `tsi1 static ok`.
- The full `pnpm verify` was not run: the brief and `TSI1-common.md` say a reviewer does not run it.
- Nothing was copied from elsewhere, so no row in `THIRD_PARTY.md` is due.
