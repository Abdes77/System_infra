// The fresh tables with the stand-in's right answers (SPEC Q40.66): a ceiling, not a quality
// reading; not measured with a real model. Nobody tunes on these tables. Only figures: nothing
// here, an error included, may show a cell, a header, a name or an id of one. No share is asserted.
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FRESH } from '../../../intake/test/fixtures/fresh/index.ts';
import type { FixtureTable } from '../../../intake/test/fixtures/index.ts';
import { mapWithPlan } from '../../../intake/test/map-with-plan.ts';
import { scoreTables } from '../../../intake/test/score-tables.ts';
import { setMockFixtures } from '../../src/adapters/model.ts';
import {
  answerLine,
  type CeilingRun,
  callsLine,
  codesOf,
  filesOf,
  isValidPlan,
  linksOf,
  missesOf,
  neverAsked,
  rightScore,
  rulesScore,
  runAll,
  scoreLine,
} from './intake-map-figures.ts';
import { clearModelSettings } from './runner.ts';
import { type EvalWorld, seedEvalWorld } from './world.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const TIMEOUT_MS = 120_000;
const TABLES = 21;

let world: EvalWorld;

beforeAll(async () => {
  // The stand-in is guaranteed: no key, model or route setting reaches the adapter.
  clearModelSettings();
  world = await seedEvalWorld();
}, TIMEOUT_MS);

afterAll(() => setMockFixtures([]));

const print = (lines: readonly string[]) => process.stdout.write(`${lines.join('\n')}\n`);

/** The lines both ways of sending the tables have. */
const linesOf = (name: string, runs: readonly CeilingRun[]) => [
  scoreLine(`fresh, ${name}, rules and stand-in`, rightScore(runs), true),
  callsLine(`fresh, ${name}`, runs),
  answerLine(`fresh, ${name}`, runs),
  `fresh, ${name}: right answers not in the plan ${JSON.stringify(codesOf(runs.flatMap(missesOf)))}, ` +
    `columns with a field and never right ${JSON.stringify(codesOf(runs.flatMap(neverAsked)))}`,
];

/** Counts, so that a failure tells a number and no table. */
function expectMapped(files: readonly (readonly FixtureTable[])[], runs: readonly CeilingRun[]) {
  expect(FRESH.length).toBe(TABLES);
  expect(files.flat().length).toBe(TABLES);
  const ended = runs.filter(({ run }) => !run.unasked && run.result.stillToAsk.length === 0);
  expect(ended.flatMap(({ tables }) => tables).length).toBe(TABLES);
  const valid = ({ tables, run }: CeilingRun) =>
    isValidPlan(tables, run.rules.plan) && isValidPlan(tables, run.result.plan);
  expect(runs.filter(valid).length).toBe(files.length);
}

describe('the fresh tables: a ceiling, not a quality reading', () => {
  it(
    'fresh: one table a file',
    async () => {
      const files = filesOf(FRESH, 1);
      const runs = await runAll(world, files);
      print([
        scoreLine('fresh, one table a file, rules only', scoreTables(FRESH, mapWithPlan), true),
        ...linesOf('one table a file', runs),
      ]);
      expectMapped(files, runs);
    },
    TIMEOUT_MS,
  );

  it(
    'fresh: three tables a file',
    async () => {
      const files = filesOf(FRESH, 3);
      const runs = await runAll(world, files);
      const links = [linksOf(runs, (run) => run.rules.plan), linksOf(runs, (r) => r.result.plan)];
      print([
        scoreLine('fresh, three tables a file, rules only', rulesScore(runs), true),
        ...linesOf('three tables a file', runs),
        `fresh, three tables a file: ${links[0]} (rules) and ${links[1]} (stand-in) of the wrong ` +
          'columns name a record of another table of their file, which a table by itself has not',
      ]);
      expectMapped(files, runs);
    },
    TIMEOUT_MS,
  );
});
