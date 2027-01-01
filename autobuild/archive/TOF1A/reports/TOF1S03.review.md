No changes needed.

Step TOF1S03, diff `30f73f70c9..d2a9179331`. The working tree holds no change of this review except this
report. No frozen contract file was changed by the step or by the review, and no path under "Do not
change". No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## What was checked by reading

- **The values:** `START_OFFERS` has one entry with exactly the values of the brief; the guards come from
  `TRIAL_DEFAULTS`. The file imports `trial-defaults.ts` only. The limit that switches enforcement on is
  named in neither seed file.
- **The lock:** the same key and hash as `trials.offers.save`, taken before the look and held until the
  commit. The look is a statement of its own after the lock, so it sees what the one before committed. It
  counts an offer in every status. The row locks of the ordinary seed (descriptions of features, plan
  features) and those of a save of staff do not exclude each other, so the longer transaction brings no
  deadlock that I can find.
- **No owner:** the ordinary seed and the offers share one transaction that is rolled back, so nothing
  stays; the command says one line and ends with 1. The test starts on a database without the seed, so
  "not the ordinary seed either" is really proved.
- **Without the option:** `seedPlatform` is unchanged and called as before. The callers in the repository
  (`regions-stack.mjs` and the three under `tools/kpi/`) pass no argument, so the new refusal of unknown
  options stops none of them.
- **The tests:** the stored row is compared whole, without `id` and `created_at`, which are looked at on
  their own. In the certain form of "two at once" and in the wait for a save, a seed without the lock
  would fail: nobody would wait for an advisory lock. The signup test uses a plan of its own and leaves
  no staff owner behind.
- **The documents:** item `7.TOF1-1` stands after 7.1, uses the two variables of 6.2, does not say that
  the 10,001st record is refused and does not mention the free version.

## Looked at and left as it is

- `someoneWaits` of `tools/seed/start-values.test.ts` gives up after 1,000 looks, 10 seconds at the least,
  and in one test that includes the start of the command. I raised it to 60 seconds and took that back:
  the command starts in about a second here, so it is no fault, and any change of code makes all six long
  parts of the gate run again. Worth doing when S08 opens the file.
- The offer leaves no row in `platform.staff_audit`, unlike a save of staff or `pnpm staff:owner`. The
  brief does not ask for one; `created_by` names the owner although they did not make it by hand.

## What was run

| Command | Result |
| --- | --- |
| `pnpm test tools/seed/` | 17 files, 425 tests passed |
| `pnpm test packages/server/test/signup/` | 13 files, 138 tests passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| the two text checks of `autobuild/plan.json` for this step | hold |
| databases named `erp_seed_%`; plan offers of `standard` in `erp_test` | none; 0 |

Not run: the whole `pnpm verify` (the brief forbids it in this step) and the six long parts. All six parts
passed on the built commit (`autobuild/logs/TOF1S03.build.2.log`), part 3/6 with the three tests that
failed in attempt 1; `tof1-gate.mjs --list`, asked for parts 1 and 3, answers that they are skipped
because this review changed nothing they run or read. The builder's report was written before that run
and still says that parts 4 to 6 are not known.
