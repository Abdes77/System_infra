# TBLK4S02, review

Two problems found, both fixed with a test that failed on the code as it was built.

1. **Medium: a bound module could be written over unseen.** `saveAll(values, { version: null })` says that the person saw no version. When the module had one by then, `options?.version ?? form.version` named the newest version read, so the save replaced what somebody else had stored. It now sends null, and the server answers with a conflict. A module whose table has no version still sends null. Changed: `packages/runtime/src/data/module-settings/bound.ts`; test "nor is a first version that came in where the person saw none"; one line in `docs/DECISIONS.md`.
2. **Low (rare, but it freezes the tab): a loop without an end after a lost answer.** `newest()` asks again until a read of its own went out. When the clock of the device had been set back since the last read, TanStack Query took the held answer for fresh and gave it without asking, so the loop ran until the clock had caught up. The answer is now marked old before it is asked for. Changed: `packages/runtime/src/data/module-settings/access.ts`; test "a lost answer is compared also after the clock of the device was set back".

## Read and left as it is

- **Requests the person may not make:** reads, refetches and writes look at the newest `me` in the cache when they go out, not at the picture on screen. A refused name, a retired entry, a missing feature or grant, an empty list of grants and a read-only stage send nothing.
- **Answers that are not theirs:** every call goes through `askFor` and every cache access through the provider's `ownCache`. The key has tenant, module and params, and the device keeps no copy. `readingRuntime` of AnswerScreen.tsx does not pass `modules` on.
- **Writing against form.tsx:** version conflict, lost answer, trimmed comparison, dropped late read, patch before the read, reset without a version, `too_large` and read-only are all there. After a successful save the runtime does not read `me` again; the builder's report says so and leaves it to TBLK4S02b.
- **Types of `packages/blocks/src/modules.ts`:** new members and last arguments are optional, and no member that was there changed its type. `error` may now stand beside `ready`.
- **A locked or missing menu entry:** `settingsHref` answers null. `settings()` itself does not look at the menu, so a person with the feature and the grant still reads. The brief can be read both ways ("Done when" and "Reading"); the builder's choice follows "Reading" and is in the report.
- **cost.test.tsx:** only added to, its old cases are unchanged.

## Commands, after the last change to the code

- `pnpm test packages/runtime/test/modules packages/blocks/test/modules.test.tsx`: 3 files, 114 tests passed.
- `bash autobuild/steps/tblk4.sh static`: typecheck, lint and check green.
- Not run: `pnpm verify` (the brief forbids it), the gate over all packages, and the shell size. Both code changes are in the lazily loaded chunk, not in the shell.

No frozen contract file and no path the builder was not allowed to change was touched, by the step or by this review. No file was copied from elsewhere.
