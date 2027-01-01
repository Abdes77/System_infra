# TIMPDW: review on the stronger model, 23 December 2026, commit 526fcebe; kept by the chain session of chain D

Written down by the track session from the chain session's message; the track session did not see the
review itself. What became of each finding is said at its end.

**Verdict:** "yes, this may merge". No must-finding.

## Findings

- **S1 (closest to a must).** A stored configuration of a format this build does not know was answered
  as "no use", not thrown (`packages/server/src/connectors/uses.ts`:185 and 203-221). Probe: a
  published document with `schemaVersion` 99 whose data source names the connection in another member
  gave `[]`. The fallback also ignored the column `format` of the entry rows. *Repaired: both throw
  (U-29).*
- **S2.** A registered count that answers `NaN`, `undefined`, `null` or a negative number read as "no
  use" (`uses.ts`:105-106). *Repaired: anything but a whole number of 0 or more throws and names the
  kind, not the value (U-31).*
- **S3.** A stored line with a misspelt member (`"Version":1`) was written with no version check and
  could create (`packages/server/src/jobs/records-import.ts`:159-171). No outside input can do it; it is
  a trap for the later writer of changes. *Repaired: a member other than `commandId`, `cells` and
  `version` is `invalid_row` (IV-15).*
- **S4.** `docs/HOWTO.md` did not say where "anything else" registers its use; the registry is complete
  only when every registration is loaded. *Documented, with why `removeConnectionUseForTests` stays.*
- **S5.** `uses.ts`:229-275 has its own SQL reader of the configuration tables, a looser copy of that of
  `@erp/config`. *A line in `autobuild/FINDINGS.md`; not moved now.*
- **S6.** The comment of `records-import.ts` did not name `out_of_range`; an id that is no UUID answered
  `[]`; a thrown error can hold a template id. *The comment says it; such an id throws (U-13); the third
  is a line in `autobuild/FINDINGS.md`.*

Three tests it found missing, added and green without a change of code: a firing schedule stores only
`commandId` and `cells`, and `importCsv` takes no version (IVC-09, IVC-08); runs of one import at the
same time write each row once (IV-16); a sound patch that brings a connection in is counted (U-30).

## Found sound

- Nothing outside the server can set a version: the only insert into `import_chunks` is
  `packages/server/src/imports/start.ts`:126, which stores `{ commandId, cells }`. Its two callers are
  `importStart` and the firing of a schedule.
- With a version a row never creates, writes only the record of its id as the importer, and never skips
  the check of the version.
- Three forced concurrent runs of one import gave every row once, no false conflict and no lost edit.
- A dry run reveals nothing more than without a version.
- Lines without a version behave as on the base.
- Every query of `connectionUses` is scoped to the tenant, and it answers kind and count only.
- Patches and removals count correctly where the loader reads the configuration; where it refuses it,
  the count is too high, as documented.

## Not checked

`pnpm verify`, K1 to K3, the browser tests, the slow run and the split-database run.
