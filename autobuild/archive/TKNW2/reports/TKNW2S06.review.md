# TKNW2S06 · Review

No changes needed.

**Independence:** the brief asks the reviewer not to read `autobuild/reports/TKNW2S06.md` before forming findings. I
printed it by mistake in the same command as the brief, before I had read the diff. I had no other contact with the
work, took no statement of it as proof, and checked the points below against the code and by running it. Whether that
is enough for the independent permissions review (`docs/REQUIREMENTS.md` section 12) is for the orchestrator to decide.

## What I ran

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The step's two test commands in one run: 12 files, 502 tests passed.
- The full `pnpm verify` was **not** run again (gate note; no code changed). `.tmp/TKNW2S06-verify.log` ends
  `exit 0 in 1691 s`.
- Six temporary faults, one at a time, each restored afterwards (no difference to the step's commit in `packages/`).
  Each made exactly one test of `procedures.test.ts` fail: `publish` on `templates.read`; no rule check at publishing;
  no publish lock; audit row written after the commit; `document` not redacted; the diff the wrong way round.
- One temporary probe, deleted: an edit with 1,000,000 malformed entries is refused 422 in about 0.1 s with a short
  answer.

## Checked by reading the code

- **Permissions:** `list` names `templates.read`; `generate`, `edit` and `publish` name `templates.write`.
  `STAFF_PERMISSIONS`, `STAFF_ROLES` and the migrations are untouched. `support` lists and is refused the rest.
- **Boundary:** the procedures exist only in the staff contract and `packages/server-admin`; nothing in the tenant API
  names or imports them. A tenant connection reads only `platform_api.knowledge_playbook_published`.
- **Publishing:** draft only, under a lock per segment and a row lock, schema and rules checked again, the earlier
  version retired in the same transaction. The unique index decides against a writer without the lock (`CONFLICT`).
- **Audit:** one row in the transaction of each write; `document` and `description` are redacted; the added detail is
  the version only.
- **Answers:** the version query does not select `brief`. Issues go out as path and code, without the message.
- **Store codes:** all are mapped to `VALIDATION`, `CONFLICT` or `NOT_FOUND`; database size and character refusals
  become `playbook_not_storable`.
- **Stored data:** a JSON `null` document and malformed or oversized `sources` are handled. The limit of 40 pages
  loses none, because the store only writes pages a document cites, and a document cites at most 40.
- **`gate.test.ts`:** the extra row (segment `x`, version 1, `retired`) is needed because `publish` has no malformed id
  to refuse. No assertion was loosened, and the row is deleted afterwards.
- **Reuse:** no duplicate of code on main found; nothing copied, so no `THIRD_PARTY.md` row is due. The two DECISIONS
  lines end the file.
- **Frozen contract files:** none changed by the step or by this review.

## Notes, nothing to repair here

- The audit row of `generate` keeps the segment's name and the regions. The brief redacts the description only.
- The size of the version list (50 whole documents) is already `TKNW2-06-1` in `autobuild/FINDINGS.md`.
- `docs/ARCHITECTURE.md` has no table row for `staff.playbooks.*`, while `staff.settingPresets.*` has one. The brief
  does not name that file, and I found no mention of it in the briefs of TKNW2S07 to S09.
