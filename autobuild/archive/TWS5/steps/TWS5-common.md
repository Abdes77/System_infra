# TWS5: what every step of this track shares

Read this once, before your brief's other files. It is no step of its own.

## The gate and the one full verify

The gate runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, your step's own checks, and looks for a line that
starts with `Verify: exit 0` in your report: `pnpm verify` can take longer than the gate's 1,000 s, so you run it once to its end.
Before any database command: `pg_ctlcluster 16 main start`. When your work and the rest of your report are done (`<id>` is your step):

1. Start the full run detached:
   `mkdir -p .tmp && rm -f .tmp/<id>-verify.log && setsid nohup bash -c 's=$(date +%s); pnpm verify > .tmp/<id>-verify.log 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> .tmp/<id>-verify.log' >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s` (each call ends within 9 minutes):
   `for i in $(seq 1 17); do tail -n 1 .tmp/<id>-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/<id>-verify.log`
3. `exit 0`: write `Verify: exit 0 in <n> s` into your report. Any other end: repair what this track broke, start again from 1. A failing
   test outside the track that passes alone (`pnpm test <file>`) is a row in `autobuild/FINDINGS.md`; run again, at most three times in all,
   then `STATUS: BLOCKED` with the failing tests. Never write a line the log does not show.

A reviewer who changes code runs the step's tests and the three `--only` commands again, not the full verify. No limit is raised, no test
or check loosened, skipped or retried. No verify or vitest process you started still runs when you finish.

## The report

`autobuild/reports/<id>.md`, line 1 `STATUS: DONE`, each "Done when" item with its proof, `Reused:` (existing code used), `Deviations:`,
`Skipped:`, `Verify: exit 0 in <n> s`. A flaky test outside the track, a timing near a limit or a minor note is one row in
`autobuild/FINDINGS.md` with an id `TWS5-<step>-<n>`, then go on.

## Rules of the product that every step keeps

- The tenant is the database handle's (`getTenantDb(tenantId)`), never an input's. No SQL joins schema `platform` with schema `tenant`.
- Writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`. Ids from `newId()`. UTC.
- Audit rows, events and logs carry ids, codes, counts and names of fields, never the text of a fact or a profile value.
- Built-in text comes from `packages/i18n/locales/en.json` (3,000 lines: find the place with `grep -n '"knowledge": {'`, never read it whole); after a change run
  `node --import tsx packages/i18n/scripts/test-language.ts` (it writes `ar-XB.json`).
- Migrations of this track: tenant `4540` to `4544` only, additive, never edited once a step has committed them.
- No new feature key, no screen, no browser test. A frozen file (`packages/*/test/contract/**`, `docs/contracts/**`) is not changed by this track.
- New lines of `docs/DECISIONS.md` go at its end and start with `- TWS5S<nn>:`.

## Another track beside this one

Track TKNW2 (branch `claude/final-build-tknw2`) adds `packages/server/src/knowledge/{look-up,playbooks}.ts`, the table
`knowledge_playbook_overrides`, `knowledge.playbook.*` and facts in the inbox's replies. Until step TWS5S13 none of it is on this branch:
do not copy, rebuild or wait for it. Where both tracks add to one file, put your lines where the brief says (never directly beside
the place TKNW2 uses), so that git merges them.

## The contract this track gives to others (word for word)

```ts
export interface KnowledgeReader { key: string; speaksTo: 'public' | 'members'; toModel: boolean }
export function defineKnowledgeReader(r: KnowledgeReader): KnowledgeReader;
export interface KnowledgeAsk { core?: boolean; categories?: readonly string[]; query?: string; limit?: number; profile?: boolean; images?: boolean; website?: boolean }
export interface KnowledgeAnswer {
  facts: readonly { id: string; category: string; title: string; content: string; origin: string; byPerson: boolean; pinned: boolean; sourceUrl: string | null; takenAt: string | null }[];
  profile: BusinessProfile | null; images: readonly KnowledgeImage[];
  website: { url: string; host: string } | null; pages: readonly { url: string }[];
  withheld: number;      // how many facts were left out, never which
  revision: string;
}
export function readKnowledge(db: TenantDb, reader: KnowledgeReader, ask: KnowledgeAsk): Promise<KnowledgeAnswer>;
```
