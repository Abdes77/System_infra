# TADOS02a · review

I wrote a function of my own from Q41.1911 and contract section 4 and ran it over the 102 states: every expected value agrees. No state
was wrong; five limits had no case, or none that told a right answer from a wrong one. All five are closed; there are now 106 states.

## Found and changed

1. **Medium: `lost_access`, `billing` and `changed_outside` never stood in a state with an alarm of today.** A function that missed them
   today passed every state. The brief asks for today, yesterday and the day before, and the builder's report and `docs/DECISIONS.md` say
   all twelve were there. In "every reason to watch at once" all seven alarms are now of today. The reader has a new check: each of the
   twelve alarms has a state of today, of yesterday and of the day before, and counts in the first two only. With the old `health.ts` it
   fails for exactly these three. The line in `docs/DECISIONS.md` is true now and stays as it is.
2. **Low: "the limits are exact, no rounding" (`docs/DECISIONS.md`) was shown only for `near_budget`, and only against rounding down.**
   New states: 30,003 of 33,337 spent (no reason), funds of 3,333 with a budget of 33,333 (`funds_low`), 401 unlisted of 40,050 spent
   (`spend_unlisted`). Limits rounded to the nearest unit passed before and are caught now.
3. **Low: no February of 29 days for the 80 %.** New state: 24 February 2028, 23 of 29 days over, 90 % spent (`near_budget`). A function
   that always gives February 28 days passed before.

## Checked, nothing to change

- `types.ts` against contract section 4 and `Pausing` against Q41.1922: same members and types.
- Null before every row of the table, `off` with campaigns running, what `unreadable` leaves out, strict and not strict limits: as the
  contract settles them. The builder's choices under `Decisions:` follow the text.
- The changed limits I tried that no state catches give the same answers for whole amounts.
- No product code, no copied file, no frozen contract file, nothing outside the step's paths but the lines in `docs/DECISIONS.md`, which
  the session appends (contract section 7).

## Run after the changes

- `tado-checks.mjs tests …/cases.test.ts` exit 0 (447 tests); `protected TADOS02a` exit 0; `scope cases` exit 0.
- `node tools/verify.mjs --only lint`, `--only typecheck`, `--only check`: exit 0 each.
- Not run: the full `pnpm verify` (contract section 1: only tests changed), and `verified TADOS02a`, which reads this report.

Changed after the full run: packages/server-admin/test/advertising/overview/cases/health.ts, packages/server-admin/test/advertising/overview/cases.test.ts
