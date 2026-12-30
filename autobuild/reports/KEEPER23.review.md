# KEEPER23 review (commit b1f583ac58)

Verdict: repair first, two points.

1. **Should, `apps/admin/test/staff-page.tsx:198`: `tabTo` no longer sees a focus that is taken away late.** It
   returns `settle()` without looking again, so when the page moves the focus during that wait, `tabTo` succeeds
   with the focus elsewhere. Before, the wait came first and the look after it. Tried with a button whose `onFocus`
   moves the focus on in a timeout: before "Tab does not reach B", now it returns with the focus on C. No staff
   page was found that does this today. Repair, tried in a private copy (that button is found again, and all of
   apps/admin but the case of point 2 passes, in about a minute):

       if (document.activeElement === el) {
         await settle();
         // A page may move the focus late: it has to stay.
         if (document.activeElement === el) return;
       }

2. **Must for the bundle, not caused by this commit: `apps/admin/test/personal-switch.test.tsx:648` fails on this
   HEAD**, also alone: the sidebar has 17 entries, the case lists 16. The commit touches neither file. The missing
   entry is `money`: add 'money' to the case's list (after 'credits', line 639), so that its label is compared too.

Found right:
- Focus traps: the page still gets every keydown first, and a handled Tab is still left to it. The checks at the
  edges of a dialog use `press`, which waits as before.
- A case over its time limit: `tabTo` is a step now and looks at `stopping` before every Tab, so it stops at the
  next one, as before.
- Frozen contract files changed: none. Not run: `pnpm verify`.

## After the review (the keeper)

1 repaired as asked. 2 is repaired on bundle 15 itself (da4fb40203).
