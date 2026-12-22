# TS7DS04 · Documents of track TS7D (added lines only)

## Outcome

The shared documents describe what track TS7D built, by added lines only (autobuild/CHAIN.md,
"Rules that keep parallel tracks from colliding", rule 4; spec Q31.25): the package and who may
import it in docs/ARCHITECTURE.md, how to make and rotate the signing keys in docs/HOWTO.md, the
threats of forged or replayed orders in docs/THREAT_MODEL.md, and the track's readings in
docs/BUILD_REPORT.md. Nothing that another track wrote is changed.

## Read

- autobuild/SPEC.md (all); autobuild/steps/TS7D-contract.md (all); docs/design/part-31.md lines 516 to 538 (2.21), 725 to 736 (2.29), 1112 to 1120 (5.2), and the "Signing keys" row of section 8 (`grep -n 'Signing keys' docs/design/part-31.md`)
- packages/regions/src/index.ts and the header comments of src/*.ts and scripts/keygen.ts (names must match the code)
- autobuild/reports/TS7DS01.md, TS7DS01.review.md, TS7DS02.md, TS7DS02.review.md, TS7DS03.md
- docs/acceptance/suites.json (entries regions-messages, test:e2e, kpi:k1, kpi:k2, frozen:reviewed, e2e-gate:reviewed), autobuild/kpi.json (K1, K2), the KRG1 row of docs/KPI_LOG.md
- docs/ARCHITECTURE.md lines 1 to 104 (sections 1 and 2); docs/HOWTO.md, its last section (the shape); docs/THREAT_MODEL.md lines 199 to 226 (a track's section: the shape)
- docs/BUILD_REPORT.md, its last section ("## Final build, track TVSP": the shape); autobuild/steps/ts7d-checks.mjs, subcommand `docs`

## Owns (added lines only; no existing line edited, moved or removed)

- docs/ARCHITECTURE.md: in section 1, one table row directly after the `packages/jobs` row, starting `` | `packages/regions` | ``
  naming `signEnvelope`, `verifyEnvelope` (with `expectFrom`), `sendEnvelope`, `readLimited`, `MemorySeenStore`,
  `generateKeyPair`, `loadPrivateKey`, `loadPublicKeys`, `pnpm regions:keygen`, that `tenantId` is null for a region-wide
  message, "track TS7D", runs in "server (nothing imports it until TS7E)". In section 2, inside the code block, one line
  `regions       -> db (/id only)   (track TS7D; server and server-admin may import it)` after the `jobs` line, and at the end
  of the bullet list one bullet starting `` - `packages/regions` `` saying it imports only `@erp/db/id` and `node:crypto`,
  `server` and `server-admin` may import it, it is server-only like `egress` and `einvoice` (`serverOnly`), `src/send.ts` is in
  tools/checks/egress-allow.json, "(`.dependency-cruiser.cjs`, track TS7D)".
- docs/HOWTO.md: a new last section `## Make and rotate the region signing keys`: `pnpm regions:keygen --kid <id>` (e.g. `cp1`
  for the control plane, `na1` for North America) prints `private=` and `public=`; the control plane's private value goes into
  `CONTROL_PLANE_SIGNING_KEY` (EU projects) and its public ones into `CONTROL_PLANE_PUBLIC_KEYS` (every region); each region's
  private value into its `REGION_SIGNING_KEY` and its public ones into `REGION_PUBLIC_KEYS` of the control plane, kept per
  region as design 2.29 has it (`REGION_PUBLIC_KEYS[from]`), and the receiver passes `expectFrom` with that region's list; the
  sentence "A region's public key never goes into `CONTROL_PLANE_PUBLIC_KEYS`."; lists are comma-separated, read by
  `loadPublicKeys`; a copy in the password manager, never in a file; a malformed value fails with `RegionKeyError` naming the
  variable. Rotation as four numbered lines starting exactly: `1. Make a pair with a new kid`, `2. Add the new public key`
  (to every list that verifies it, deployed everywhere first), `3. Switch the private key`, `4. Remove the old public key`. Say
  the variables are read from TS7E on (nothing reads them yet), and that packages/regions/test/vector.json is a test vector.
- docs/THREAT_MODEL.md: a new section `## Signed messages between the control plane and the regions (track TS7D)` directly
  before `## What is accepted`, shaped like the TRST1 section: an intro (decision 004, design 2.21, Ed25519, a region holds only
  public keys, so a broken-into region cannot forge an order to another); a table `| Boundary | Threat | Control | Proof |` with
  at least eight rows: a forged order, a changed byte, a replayed order (`SeenStore`; the receiver's table is TS7E's), an order
  for another region (`wrong_recipient`), a message claiming another sender (`wrong_sender`, `expectFrom`), an old order
  (`stale`, 300 s), an oversize body (`too_large` before parsing), a leaked or rotated key (key ids, several public keys), a key
  value in an error or log; each proof cell holds only file paths in backticks that exist (`packages/regions/test/…`,
  `packages/regions/test/vector.json`). Then the receiver duties TS7E must keep, with these words: the route "reads at most
  `maxBytes + 1` bytes" (`readLimited`) before `verifyEnvelope`; it checks `envelope.from` against the list that verified it
  (`expectFrom`); a `SeenStore` keeps ids "at least `2 × maxSkewSeconds`"; the id is recorded "in the same transaction" that
  applies the envelope. Then residual risks: a stolen control plane private key signs any order until rotated; a region's key
  wrongly placed in `CONTROL_PLANE_PUBLIC_KEYS` would let that region order others.
- docs/BUILD_REPORT.md: a new last section `## Final build, track TS7D`: one paragraph on what was added and that nothing changes
  for people using the app; a requirement table Q31.20 to Q31.25 (result, files, proof, step); a reading table with rows for
  KRG1 (from docs/KPI_LOG.md), K1 and K2 (from autobuild/kpi.json), `pnpm test:e2e` (passed count from
  docs/acceptance/suites.json) and a row that starts with `regions-messages` and carries its result cell exactly as in
  docs/acceptance/suites.json (`node tools/checks/report.mjs` reads the first row whose first cell is a suite id); a line
  starting `Not verified:` (no hosted region exists; nothing sends or receives envelopes until TS7E; the Fable look at the
  signing review is owed, done on Opus).
- docs/DECISIONS.md: one line at the very end, `- TS7DS04: …` (what the documents now say and where).

## Do not change

- Code, tools, tests, docs/acceptance/**, docs/contracts/**, docs/design/**, docs/plan/**, docs/REQUIREMENTS.md, CLAUDE.md,
  docs/README.md, docs/HUMAN_TODO.md (the keys are TS7E's owner work), docs/RUNBOOK.md, anything under autobuild/

## Interfaces

- Readings come from the files named in "Read", never from memory; numbers copied as they stand. A reading that is not `pass`
  is written as it is, with what failed.
- `node autobuild/steps/ts7d-checks.mjs docs` compares the documents with the commit `autobuild: plan for erp-final-TS7D` and
  fails on any removed or changed line in ARCHITECTURE, HOWTO, THREAT_MODEL, BUILD_REPORT, DECISIONS, KPI_LOG, HUMAN_TODO, RUNBOOK.

## Done when

- `pnpm verify` exits 0
- `node autobuild/steps/ts7d-checks.mjs docs` prints `docs: ok`
- `node tools/checks/report.mjs` exits 0 and `node tools/checks/kpi-log.mjs KRG1` exits 0
- every name the new lines use (functions, constants, codes, commands, files, variables) exists in packages/regions or in design 2.21

## Out of scope

- Environment variables in `.env.example`, `docs/HUMAN_TODO.md` entries for the keys, the runbook (TS7E); any code change

## For the reviewer

Compare each new line with the code, the reports and the readings: names, codes, limits (300 s, 1 MiB, 256-character header),
the order of checks (contract section 5), `wrong_sender`, the receiver duties and the rotation steps must be exactly what
was built. Fix wording only; keep every change an added line.
