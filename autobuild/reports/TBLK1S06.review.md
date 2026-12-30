No changes needed.

Nothing in the step was wrong, so no code, test or frozen file was changed by this review. The step changed no frozen contract file, no path under "Do not change" and copied no file from elsewhere.

What I checked

- **Brief and design 4.1 to 4.4, line by line** against `tools/modules/catalogue.ts`, `tools/checks/module-catalogue.mjs` and `packages/module-registry/src/catalogue.ts`. Every member the brief names is written, and feature, effect, scope, grant and permission come only from the procedure's `meta`. The five decisions in docs/DECISIONS.md fit the brief.
- **A wrong right in the file.** In a scratch clone (removed since) I registered an operation over `records.create` with `grant: 'nobody'`, `feature: 'free'` and `effect: 'read'` forced into the declaration. The file got `core`, `change`, `tenant` and no grant, as the `meta` has it.
- **Parts of the wrong list.** A client operation over the staff procedure `tenants.suspend` is refused as "there is no procedure", its unknown view in `refresh` is named, and so is each missing text, also that of an arg named `apiKey`.
- **A removed name after a merge of main.** In the same clone, main had two names and the merge commit dropped them: the check failed and named both. Without `origin/main` it passes with "not compared with main". Both jobs of `.github/workflows/ci.yml` that set a depth fetch the full history.
- **Fixtures.** I read the seven `expect.txt` files and the input of `stale`. Run directly, `label-without-text` and `missing` each gave exactly one fault, the expected one; the rest I saw through the selftest only.
- **Types.** `tools/` is in no `tsc` project, so I ran `tsc` over `tools/modules/**` with a temporary config (removed): no error. This closes the open point in the builder's report.

Commands run

- `pnpm test tools/modules packages/module-registry`: 6 files, 153 tests passed.
- `pnpm check:selftest`: "selftest ok: 269 fixtures of 47 checks".
- `node tools/checks/module-catalogue.mjs`: ok, 0 names in both lists, 0.9 s.

Not run: the full verify (as the brief says; there was no log of one for this step), and typecheck, lint and check through `tools/verify.mjs`, because no file changed since the builder's green runs of them.

For later steps (no fault of this one)

- A text that exists only in plural forms (`done_one`, `done_other`) counts as missing. That is right as long as `doneKey` is read without a count. A step that gives a batch operation a counted text needs the plain key too, or has to extend the check together with `run`.
- When the files get entries, TypeScript will read `kind` from the JSON as `string`. TBLK1S07 should take the import as `CatalogueEntry[]` with a cast in one place per app, or TBLK2's first part may stop the type check. I did not try this.
