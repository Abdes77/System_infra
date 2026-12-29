# TAS3S02 · The table of kept recordings and the setting

## Outcome

A workspace can decide that voice recordings are kept; until it does, nothing is. The table those recordings will be listed in exists in
every tenant database, is walled off per tenant, and a tenant restore knows what to do with it and never switches keeping on again. Nothing writes to it yet (TAS3S05).

## Read

- autobuild/SPEC.md: Q46.77
- docs/HOWTO.md: "Add a migration", "Add a tenant table", "Declare a module setting"
- packages/db/migrations/tenant/1000_print_outputs.sql (the pattern); packages/db/src/schema/tenant.ts at `printOutputs`
- packages/db/src/tenant-tables.ts; packages/db/test/tenant-rows.ts at `print_outputs`; packages/db/test/client-role.extras.json at `tenant.print_outputs`
- packages/db/test/print-outputs-table.test.ts (the test to follow)
- packages/server/src/shell/settings.ts, packages/server/src/settings-module/modules.ts; packages/i18n/test/i18n.test.ts (its list of namespaces)
- packages/server-admin/src/restore/replay.ts lines 1 to 130 (`registerRestoreReplay`), restore/swap.ts lines 345 to 365 (where hooks run), jobs/tenant-restore.ts from line 85, packages/server-admin/test/restore/swap.test.ts from line 510
- packages/db/migrations/tenant/3790_module_settings.sql

## Owns

- packages/db/migrations/tenant/4620_voice_recordings.sql; its lines in the four files of packages/db above; packages/db/test/voice-recordings-table.test.ts
- packages/server/src/voice/settings.ts, one line in settings-module/modules.ts, its two constants in packages/server/src/index.ts, packages/server/test/voice/settings.test.ts
- its lines in packages/i18n/locales/en.json and ar-XB.json, the list in packages/i18n/test/i18n.test.ts; docs/SETTINGS.md (generated)
- packages/server-admin/src/restore/voice.ts, its one call in jobs/tenant-restore.ts, packages/server-admin/test/restore/voice.test.ts

## Interfaces

- `tenant.voice_recordings`, primary key `(tenant_id, id)`: `user_id uuid not null`, `file_id uuid not null`, `seconds int not null` (0 to 600), `language text not null` (at most
  35 characters), `created_at timestamptz not null default now()`, `expires_at timestamptz not null default now() + interval '30 days'`. Index `(tenant_id, user_id, created_at desc, id)` for
  the speaker's list, index `(tenant_id, expires_at)` for the sweep. `tenant_fn.protect`. The app roles keep `DELETE`: a removed recording's row goes.
  A new table only: nothing existing is altered. Block 4620 to 4629 is this track's.
- Restore kind **`keep`**: a recording its speaker removed must not come back with a restore, and one made after the snapshot must stay listed so that the sweep still
  removes its sound. Write that reason as the comment beside the entry and as a decision line.
- Module id `assistant`, in the file `packages/server/src/voice/settings.ts`: setting `voice.keepRecordings`, `f.boolean()`, default `false`, `tenantEditable: true`, **`scopes: ['tenant']`** only (as `navigation.members`): a staff preset must never start
  recording in a workspace that did not choose it. Label and help under `assistant:voice.*`; the help says in plain words: recordings are kept 30 days, only the person who spoke sees and removes them, a restore of the workspace switches this off, off means nothing is kept.
  Export `ASSISTANT_MODULE` and `VOICE_KEEP_RECORDINGS`. The file imports nothing but `@erp/settings-registry`.
- **Beside TAS8** (its branch, 23 December 2026): it declares no settings module, so nothing is joined today; if one named `assistant` is there when the branches meet, both lists go into one `defineModule('assistant', [...])`. It does add a top-level object `"assistant"` to en.json: two such keys in
  one file merge without a conflict and the last one silently wins. Write under `For the chain session:` that the second track to land joins both into one object. The namespace goes into the test's list, not into `NAMESPACES` of init.ts (no screen reads it yet; TAS8 does the same).
- **After a restore, keeping is off.** `module_settings` is restored, so an older `true` would come back and people would be recorded without a new decision. `registerVoiceRestoreReplay()` (restore/voice.ts) registers the hook `voice.keep_recordings.off` once per process, called where the restore job is
  registered. In the swap's transaction it sets a stored value of this one setting other than `false` to `false` and raises its `version`; nothing else changes, and a tenant without the row gets none. Decision line.
- English in en.json; ar-XB.json is made by `pnpm i18n:test-language`. Then `pnpm settings:docs`.

## Rules of this track

- No account, no key, no paid call: tests use an injected `fetch`, a server on 127.0.0.1 or the stand-in, never the vendor.
- Sound, text heard, text to speak and the provider's key never reach a log, an error message, a trace or a table (the one
  exception is the kept recording of TAS3S05). A missing variable never stops the app from starting.
- Tracks TAS8, TAS9 and TAS10 are built beside this one: in shared files add lines, restructure nothing. Decisions are lines
  `- TAS3S02: …` in the section `## Final build, track TAS3` at the end of docs/DECISIONS.md (make it if it is missing).

## Commands

`pg_ctlcluster 16 main start` first. While you work, the step's own checks: `pnpm db:setup`, `pnpm db:migrate` twice (the second applies 0 files), the tests named below, and once `pnpm kpi:k1 --gate` (about 220 s, in the background). Only the gate runs K4.
Then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (44 s, 4 s, 76 s; the gate runs them again). Last, when
every other file is final, one full verify to its end, in the background, nothing edited and nothing else running meanwhile. Expect
about 30 minutes (1,820 to 1,910 s measured by the neighbour tracks); over 1,000 s is no failure of this step.

```sh
mkdir -p .tmp/tas3; cat > .tmp/tas3/verify.sh <<'SH'
L=.tmp/tas3/verify-$1.log; rm -f $L; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L 2>&1; c=$?; echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tas3/verify.sh TAS3S02 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas3/verify-TAS3S02.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas3/verify-TAS3S02.log
```

Repeat the last line until `VERIFY-END` shows. Exit 0: the report gets the line `Verify: exit 0 in <n> s`, from the first
character, no bullet. The gate reads the last line of the log and refuses a log older than changed code: after a later edit of code
or a test, run it again. A red test caused by an earlier step of this track is repaired here and named under `Deviations:`; one that
has nothing to do with the track and is red twice is `STATUS: BLOCKED` with its name. Never raise a limit, skip or loosen a test.

## Done when

- `pnpm db:migrate` exits 0 twice; the second run applies nothing
- `pnpm test packages/db/test/voice-recordings-table.test.ts packages/db/test/tenant-tables.test.ts` passes: columns, checks, defaults (30 days), both indexes used by the two reads, tenant B's row invisible and
  unwritable for tenant A, the restore kind
- `pnpm test:contract packages/db/test/contract/client-role.test.ts packages/db/test/contract/rls-catalog.test.ts` passes with no frozen file changed
- `pnpm test packages/server/test/settings-module packages/server/test/voice/settings.test.ts packages/i18n` passes: off by default, an administrator's value read back through `moduleSettingsFor`, a non-boolean refused, a staff preset for it refused, another tenant's value never read
- `pnpm test packages/server-admin/test/restore/voice.test.ts packages/server-admin/test/restore/swap.test.ts` passes: a restored `true` ends as `false` with a higher version; `false`, a missing row, other settings and other tenants stay as they are
- `pnpm kpi:k1 --gate` exits 0 within 240 s, the limit of the acceptance (218.8 s before this track); its seconds stand in the report
- the report has the line `Verify: exit 0 in <n> s`

## For the reviewer

You did not see the work. A new tenant table and a change to what a restore brings back: check tenant_id first in the key and both indexes, protect, the grants, the restore kind and its reason, and that the hook can touch no other setting and no other tenant.
Run the step's own checks and the three `node tools/verify.mjs --only …` phases. Run the full `pnpm verify` **only if you changed
product code** (anything but tests and documents), with `bash .tmp/tas3/verify.sh TAS3S02` as under "Commands" (about 30 minutes); the
gate asks for it then. This replaces "keep pnpm verify passing" of your prompt and rule 4. A second implementation of something the
repository already has is a MUST.

## Out of scope

- Writing, listing, removing or sweeping recordings and the file kind `voice_recording` (TAS3S05); the switch's screen (`UI deferred:`)
