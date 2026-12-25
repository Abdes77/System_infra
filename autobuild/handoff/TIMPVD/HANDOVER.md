# TIMPVD: hand-over, 25 December 2026, 02:15 UTC

- **Done and reviewed:** TIMPVDS01a (facts), TIMPVDS01b (the fake).
- **In work:** TIMPVDS02 (the connector), attempt 1. Its files are uncommitted until the gate passes; `TIMPVDS02.patch` beside this file holds them as they were at 02:15 UTC, with the corrected briefs of 03a to 03d and 04. In a new checkout: `git apply autobuild/handoff/TIMPVD/TIMPVDS02.patch`.
- The builder's full verify began at 02:06 UTC and writes `.tmp/mo-verify-TIMPVDS02.log`; the result is `.tmp/verify/vitest.json`. An adversarial reading was applied before it: a slow regular expression, the group's id, older error forms, `ids: null`, `left`, `resetMs`, `capabilities` in `page_levels`.
- **Next:** `node autobuild/ab.mjs start` (with `takeover` in a new session). When the builder has reported: `node autobuild/ab.mjs gate --wait 540`, then the review, then 03a. If the builder was cut off, start the same step's agent again; the tree holds its work.
- **Before 03a:** the connector must give `left`, `resetMs`, `group`, `ids: null`, and `page_levels` with `capabilities`; the briefs count on them.
- **Before 05a:** merge `main`.
- Check-in: `trig_01JcC1wA4X3VL8hvNGxs1o2y`. The key `intake.monday` stays off: the vendor's terms wait for the owner (12.TIMPVD-1).
