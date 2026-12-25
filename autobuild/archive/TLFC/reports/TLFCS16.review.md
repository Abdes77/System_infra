Four problems found and fixed, all in the credits and the owner's lines. The workflow and its test needed no change.

## Found and fixed

Files changed: `THIRD_PARTY.md` and `docs/HUMAN_TODO.md` (still added lines only: 68 and 19).

1. **Foursquare's notice was not kept (medium).** `THIRD_PARTY.md` said "their notice is kept" and quoted one copyright line. The notice asks to be preserved in full, and the builder had reported that it was not fetched. I read it on 24 December 2026 at the address the attribution page of Overture links to (https://opensource.foursquare.com/places-notice-txt/). It now stands in full at the end of `## Open data`; compared by program with the page, ignoring white space: equal.
2. **A statement that was not true (medium).** It said that the rows "are marked as changed" and that a licence copy "goes with the rows". Nothing does that: a place in the bucket has only `source: 'overture'`, so rows from Foursquare cannot be told apart. The text now says so, and that licence, notice and statement of changes are therefore shown for the whole catalogue. `39.TLFC-4` now lists all that the page must hold, also how a business is removed (design 39-4), which was missing.
3. **The import's key might fail at the first file (medium, not confirmed).** The import asks for each file before it writes it, and takes a 403 as a failure. AWS documents 404 for a missing file only with `ListBucket`; I found no source that a `ListBucket` limited by a condition on `s3:prefix` is enough. `39.TLFC-1` now has one command that tells before the first run, and what to do on 403.
4. **Work listed for the owner that is Claude's (low).** `39.TLFC-1` and `39.TLFC-2` said "owner or Claude". By `docs/ACCOUNTS.md` Claude does such items with the stored key, and the AWS keys are already asked for in item 2.11. Both now say Claude. The database secret points to items 10.2 and 3.2, which already set it.

Also made exact: the names and numbers in an answer of Norway's register are compared and thrown away.

No test was added: no behaviour changed.

## Checked, no change needed

- **Triggers and permissions.** By hand and monthly only, `contents: read`, one job. No pull request reaches a secret. Only the first step and the import step hold secrets, not the installation.
- **Inputs as commands.** They reach the shell as quoted variables. The test uses a stand-in for `pnpm`, so I tried the real pnpm 10.28.0 with quotes, `$(...)`, backticks, line breaks and `*` in the arguments: all arrived as plain text and nothing ran. An input such as `--clean` in the field `release` is refused with exit 2.
- **Secrets in the log.** The first step prints names only. The command prints neither address nor key.
- **Without the bucket** every later step is skipped, with a green end.
- **The command.** Each option exists in `places-import.mjs`; `--clean` goes alone. The script in `package.json` has the memory limit of the measured run.
- **Time and size.** Measured: 24 minutes, 3.2 GiB of memory, 3.8 GiB of disk, for reading and packing. The limit is 300 minutes. Sending 16,143 files was not measured.
- **Licence texts.** Downloaded again from v3.27.0: all three have the same SHA-256 as the files. The datasets and licences agree with the attribution page. The NLOD statement is the one of its section 5; its address answers.
- **What is taken and how it is changed** agrees with `place.mjs` and `register.ts`.
- **`39.TLFC-1b`**: the app's key without `ListBucket` is meant so; `reader.ts` says that a missing file then comes as `store_failed`. The line stays.
- No frozen contract file changed. Nothing copied from a project that is not allowed.

## For the orchestrator

- **`--only lint` is red because of another file**: `tools/finder/.rv-net.mjs`, untracked, not of this step, probably a reviewer's scratch file. Its two errors are the only ones in the tree. It must be gone before the commit. I did not touch it.
- The report has no line `Verify: exit 0` yet; it points to the shared run. I changed only Markdown after that run.
- `workflow_dispatch` can be started from any branch, with that branch's code and the secrets, by anyone who may write to the repository. The brief does not ask for a limit to `main`, as `ci.yml` has, so I left it.

## Run after the changes

- `pnpm test tools/finder/test/workflow.test.ts`: 1 file, 11 tests passed.
- `pnpm check:licences`: ok, 814 packages. `node tools/checks/ci-workflow.mjs`: ok. `biome check` on the workflow and the test: clean.
- `node tools/verify.mjs --only typecheck`, `--only check`: exit 0. `--only lint`: exit 1, on the file above only.
- Not run: the full verify (by order), `pnpm test tools/finder` as a whole, the workflow itself, any call to a bucket, a hosted database or Norway's register.
