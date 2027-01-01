# TIMPSS07a · An import stays silent, and a person's own change does not

## Outcome

What an import writes sets off nothing the person did not choose, webhooks included, and no write of a person becomes quiet because of an import's ledger.

## Read

- autobuild/steps/_common.md; the design C5 to C7; autobuild/reports/TIMPSS01.md, `## Noise`; autobuild/FINDINGS.md, the line TIMPS1-F3
- packages/server/src/intake/mark.ts; jobs/workflows-trigger.ts, jobs/webhooks-fanout.ts; webhooks/events.ts, webhooks/reaction.ts; packages/server/test/isolation/intake-cases/mark.ts

## Owns

- packages/server/src/intake/mark.ts; packages/server/src/jobs/webhooks-fanout.ts
- packages/server/test/intake/mark.test.ts, packages/server/test/webhooks/fanout.test.ts (added cases)

## Do not change

- packages/records; `isolation/intake-cases/mark.ts`; the reader of workflows.

## Interfaces

- **TIMPS1-F3.** A `handed` row must not make another version of its record quiet for good. Narrow the mark (a new row's own version is 1; for an update nothing but the version the write claimed), or prove by test that a person cannot use such an id. Say which and why; the record's history stays the truth.
- **Webhooks.** `webhooks.fanout` asks `isQuiet(ctx.db, written, 'webhooks')` for `record.*` events after `wantedBy` and before its commit, as `workflows.trigger` does. `def.subject` gives no version: take type, id and version from `event.payload`. S01 found no other noisy reader; `webhooks.deliver` only sends rows the fan-out made.

## Done when

- `pnpm test packages/server/test/intake/mark.test.ts packages/server/test/webhooks/fanout.test.ts packages/server/test/isolation/intake.test.ts` passes
- An imported record queues no delivery by default, one with `setsOff: ['webhooks']`, and an ordinary save always does; the finding has its test
- typecheck, lint and check pass; `node autobuild/steps/timps-gate.mjs owns TIMPSS07a` passes; the report has `F3:` with the way chosen
- Reviewer's faults, each red: `isQuiet` asked after the delivery is written; the mark by record id alone; the question asked for every topic. A reviewer never runs the full verify

## Out of scope

- The full verify: S05's run covers this step. Settling (S07).
