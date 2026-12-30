One problem found and repaired, in a test helper outside the step's own code. The catalogue and its check needed no change.

The step changed no frozen contract file, no path under "Do not change" and copied no file from elsewhere; neither did this review.

## Second review: the red full verify

**Problem (serious: it stops the gate; not caused by the catalogue).** The full verify had one failure in 150,404 tests: `tools/test/verify-no-browser.test.ts`, "no test file that a Vitest project collects starts a browser", "Test timed out in 5000ms". It found no browser; it was too slow.

- **Cause:** the test asks for each of about 3,500 test files which project runs it, through `globMatches` of `vitest.config.ts`. `matchesGlob` of Node compiles its pattern on every call, about 100,000 times here: 1.7 s of the 2.0 s the test took on an idle machine. The logs of S01 to S05 show the whole file at 2.6 to 3.4 s; this run, the first with the newest main merged, had 5.3 s.
- **Repair, `vitest.config.ts`:** `globMatches` first compares the plain folder names a pattern begins with (`packages/db/` of `packages/db/**`) and compiles the pattern only when the file begins that way. No time limit, test, project or list of files was changed.
- **Test, `tools/test/vitest-projects.test.ts`:** seven more pairs in the case that holds `globMatches` equal to `matchesGlob`: a folder whose name only begins the same, the folder itself, `server*`, a brace at the start, `..`, `**`.

Proof

- Every pattern of the config that is not a plain path, against every test file: 31 patterns, 3,596 files, 111,476 pairs, no answer differs from `matchesGlob` (a scratch script, removed).
- The test that failed passes. Idle: 2.0 s before, 1.0 s after. With eight busy processes on the four CPUs, one run each: 4.0 s before, 2.1 s after.
- `verify-no-browser.test.ts` and `vitest-projects.test.ts`: 92 tests passed.
- `pnpm test tools/modules packages/module-registry`: 6 files, 153 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok; check includes "selftest ok: 282 fixtures of 48 checks".

**Not run: the full verify**, as the brief says. The log in `.tmp/tblk1/verify-TBLK1S06.log` is still the red one of the code before this repair, so `tblk1.sh verified TBLK1S06` stays red until a new full verify of this code has ended green.

## First review: the step itself

These are the findings of the first review; of its commands, the second review repeated only those listed above.

What I checked

- **Brief and design 4.1 to 4.4, line by line** against `tools/modules/catalogue.ts`, `tools/checks/module-catalogue.mjs` and `packages/module-registry/src/catalogue.ts`. Every member the brief names is written, and feature, effect, scope, grant and permission come only from the procedure's `meta`. The five decisions in docs/DECISIONS.md fit the brief.
- **A wrong right in the file.** In a scratch clone (removed since) I registered an operation over `records.create` with `grant: 'nobody'`, `feature: 'free'` and `effect: 'read'` forced into the declaration. The file got `core`, `change`, `tenant` and no grant, as the `meta` has it.
- **Parts of the wrong list.** A client operation over the staff procedure `tenants.suspend` is refused as "there is no procedure", its unknown view in `refresh` is named, and so is each missing text, also that of an arg named `apiKey`.
- **A removed name after a merge of main.** In the same clone, main had two names and the merge commit dropped them: the check failed and named both. Without `origin/main` it passes with "not compared with main". Both jobs of `.github/workflows/ci.yml` that set a depth fetch the full history.
- **Fixtures.** I read the seven `expect.txt` files and the input of `stale`. Run directly, `label-without-text` and `missing` each gave exactly one fault, the expected one; the rest I saw through the selftest only.
- **Types.** `tools/` is in no `tsc` project, so I ran `tsc` over `tools/modules/**` with a temporary config (removed): no error. This closes the open point in the builder's report.

For later steps (no fault of this one)

- A text that exists only in plural forms (`done_one`, `done_other`) counts as missing. That is right as long as `doneKey` is read without a count. A step that gives a batch operation a counted text needs the plain key too, or has to extend the check together with `run`.
- When the files get entries, TypeScript will read `kind` from the JSON as `string`. TBLK1S07 should take the import as `CatalogueEntry[]` with a cast in one place per app, or TBLK2's first part may stop the type check. I did not try this.
