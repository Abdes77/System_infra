# TSI1S10c · The browser proof of both pages

## Outcome

One journey through both pages in a real browser against the real server, and an accessibility scan, at most 60 seconds together. The seconds are measured and reported.

## Read

- autobuild/steps/TSI1-common.md
- e2e/admin/credits.spec.ts and e2e/admin/helpers.ts (`signInStaff`, `ADMIN`), e2e/helpers.ts (`call`), e2e/db.ts (rows written by a test), e2e/plan-pages.ts (`scanEverywhere`, `scanOpen`), e2e/a11y/scan.ts, e2e/README.md
- apps/admin/src/routes/automations/**; packages/i18n/locales/en.json `admin.automations`
- docs/HOWTO.md, "Skip or exclude a browser test" (what is not allowed)

## Owns

- e2e/admin/automations.spec.ts, e2e/a11y/automations.spec.ts (one test each); a helper in e2e/db.ts that registers `knowledge.extract` with the versions the journey needs
- Repairs of the two pages that the browser shows to be needed
- docs/acceptance/suites.json, only as `pnpm accept:run` writes it (gate)

## Do not change

- Other spec files, playwright.config.ts, tools/accept/suites.json (S13 raises the floor), page-parts.tsx

## Interfaces

- The journey (`e2e/admin/automations.spec.ts`): the owner opens *Automations* from the menu; `knowledge.extract` is there with version 1 from the code. Nothing registers it by itself here: `.env.e2e` has `FLEET_TICKS=off`, and the whole tick of the admin cron would disturb `credits.spec.ts`. The helper in e2e/db.ts writes the row and version 1 with the real base and its real hash (content from `packages/server/src/knowledge/automation.ts`, which is data only; hash as `contentSha256`: SHA-256 of `canonicalJson`), when they are not there. The journey opens version 1; changes the wording and saves; a text with a link in it is refused at its field first; sees the difference; goes to an earlier version that the
  helper gave the state `kept`, puts it back with a reason; the list and the last events show it; switches *Use the version of the code* for all, confirms, sees the line above the list, and switches it off again. Support, in a context of its own, has no entry in the menu and gets the no-permission state on the address.
- The scan (`e2e/a11y/automations.spec.ts`): each page once with `scanEverywhere`, the version page with its drawer open. Both files leave the switches off and the pointer where they found it: other spec files share the database.
- No fixed waits. If the two files together take over 60 seconds, make them faster (one sign-in per context, the writes that the journey does not show through `call`), never by leaving out a state named here.

## Done when

- `node autobuild/steps/tsi1-checks.mjs browser TSI1S10c` exits 0: both files pass and take at most 60 s together
- the report has the line `Browser seconds: <n> of 60 (journey <a>, scan <b>)` as the command printed it, with the seconds of three runs behind it
- the whole accessibility suite: `pnpm accept:run --only test:a11y --strict` **(gate)**
- three pictures (list, version, drawer; 1600 and 390 px wide) are looked at against `ShellDesktop.dc.html`, `BlockDetail.dc.html`, `BlockForm.dc.html` and `ShellMobile.dc.html`; what differs is repaired or named; they are not committed
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; every server is stopped

The full `pnpm verify` is run (`tsi1-checks.mjs full TSI1S10c`) only when a file under `apps/` or `packages/` was changed, the catalog included; then the gate asks for its stamp and for the line `Verify: exit 0 in <seconds> s`.

## For the reviewer

Yours is also the review of TSI1S10b (apps/admin/src/routes/automations/version.tsx, parts.tsx, write.tsx and its test): read its brief. Then this: does the journey prove what it says (a run after the switch is S10's test, not this one), and what would a person with a screen reader hear on the version page: headings, the state, which version is open, what a refused part says?

## Out of scope

- The full browser suite (S13).
