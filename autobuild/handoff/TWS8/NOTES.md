# TWS8: rulings and answers (31 December 2026)

## From the chain session, 21:26 UTC
- The clause of docs/contracts/permissions.md 6.1/6.2 is allowed (standing consent): reason in docs/DECISIONS.md, read in S03 by an independent agent, and part of the Fable review. The job's store has create, and find by e-mail or phone, nothing more.
- The page "Enquiries" is not needed for go-live. It is recorded as owed with TBLK2, TBLK3 and TBLK5 on the board's list; in docs/HUMAN_TODO.md only if a person must do something.
- Nothing a stranger sent may be lost without a person seeing it: a `suspect` form, an entry whose lead could not be made (`failed`) and one without a binding give the admins a notice with what was sent, as plain text, and how to accept or discard it, and are counted where staff look.
- When the binding finds nothing, the form still stores the entry and the admins get the notice.

How it is built (track session): the row of a notification holds identifiers only (notifications/notify.ts, design part 7, 2.4), and a copy would survive an erasure. So the text is NOT stored: the kind's `bodyDetail` (notifications/kinds.ts) reads the entry when the notice is opened, for a reader who still has the grant `customize`, plain text, cut to a stated length, the newest few and "and n more". Still at most one notice a day with a number (Q45.804). It must not leave in e-mail or push, which nobody can erase: if delivery would carry `bodyDetail`, those channels get the number only.

## From TWS1, 21:23 UTC
- All list lines: no objection. A tenant table also needs export-columns.ts and the restore's lists. Erasure lines run in key order: `entries` before `outcomes`.
- e2e/sites.spec.ts and `removeSite` are free for S06: keep one test and every assertion that is there; test:e2e stands at about 2,378 of 2,400 s.
- serve.ts, refusal `site_presentation_only` (about line 391): this track may change it. Only the BODY may differ, by Accept; place in the order, 403, no-store and the JSON for whoever accepts JSON stay. The page has the site app's usual headers, its text from the catalog, says nothing about why; a case for both; the independent review reads it.
- Do not take merge 12 (788bd8dbcf). Merge 13 (main 2efc83bb8f, restore rule 3811 to 3815) is being made. S11a and S11b add only files under tools/kpi; S12 may repair anything in sites/, TWS1 tells us if a signature changes.

## After the plan's second round, 31 December
- An entry whose lead could not be made stays `received` with an `error_code`; `failed` is only an end without a lead.
- `bodyDetail` goes into the instant e-mail, so S04 adds an optional `openDetail`, asked only in `notifications.list` for a reader with `customize`.
- Whole verify at S03, S06, S08: the track session runs `bash autobuild/handoff/TWS8/verify-run.sh <step>` between build and gate; `verify-check.sh` proves it.
