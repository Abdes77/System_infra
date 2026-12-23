// KIMP2b: the share of fixture columns `proposePlan` gives the right field, the wrong one, and the
// share of tables with the right type. The lines it prints are the measured figures; the held-out
// tables show only theirs. A wrong field is worse than an open one, so its limit is never traded.
// All three figures are asserted here, for all tables and for the held-out ones, with the limits
// 0.45 and 0.05 of O1. The held-out tables were used to choose these limits; on the fresh tables,
// which were not, right fields and right types are under their limits, so KIMP2b is missed there
// (kpi-fresh.test.ts; docs/DECISIONS.md, TIMPKS09E, O1).
import { describe, expect, it } from 'vitest';
import {
  detectColumns,
  loadDictionary,
  planIssues,
  planSchema,
  proposePlan,
} from '../src/index.ts';
import { FIXTURES, toTable } from './fixtures/index.ts';
import { TARGETS } from './fixtures/targets.ts';
import { mapWithPlan, proposeTable } from './map-with-plan.ts';
import { LIMITS, type MappingScore, mappingFailures, scoreMapping } from './score.ts';

const { all, heldOut, misses } = scoreMapping(mapWithPlan);
const figures = (name: string, score: MappingScore) =>
  `KIMP2b ${name}: right ${score.rightShare} % (${score.right} of ${score.withField}), ` +
  `wrong ${score.wrongShare} % (${score.wrong}), ` +
  `type ${score.typeShare} % (${score.typeRight} of ${score.tables})` +
  `${score.typeShare < LIMITS.type ? `, limit ${LIMITS.type} %: MISSED` : ''}\n`;
process.stdout.write(figures('all tables', all) + figures('held-out tables', heldOut));
for (const miss of misses) process.stdout.write(`  ${miss}\n`);

describe('the plans of the fixture tables', () => {
  it('KIMP2b: all tables', () => {
    expect(all.wrongShare).toBeLessThanOrEqual(LIMITS.wrong);
    expect(all.rightShare).toBeGreaterThanOrEqual(LIMITS.right);
    expect(all.typeShare).toBeGreaterThanOrEqual(LIMITS.type);
    expect(mappingFailures(mapWithPlan)).toEqual([]);
  });

  it('KIMP2b: held-out tables', () => {
    expect(heldOut.wrongShare).toBeLessThanOrEqual(LIMITS.wrong);
    expect(heldOut.rightShare).toBeGreaterThanOrEqual(LIMITS.right);
    expect(heldOut.typeShare).toBeGreaterThanOrEqual(LIMITS.type);
    expect(mappingFailures(mapWithPlan)).toEqual([]);
  });

  it('O10: the plan of every table passes the schema and has no error', () => {
    const tables = FIXTURES.map(toTable);
    const together = proposePlan({
      tables: tables.map((table, n) => ({
        table: { ...table, name: `${n} ${table.name}` },
        profiles: detectColumns(table),
      })),
      targets: TARGETS,
      dictionary: loadDictionary(['en', 'sv']),
      hints: { allowNewFields: true },
    });
    const named = tables.map((table, n) => ({ ...table, name: `${n} ${table.name}` }));
    const answers = [
      { plan: together.plan, tables: named },
      ...tables.map((table) => ({ plan: proposeTable(table, TARGETS).plan, tables: [table] })),
    ];
    // Only counts: a message must not show a held-out table.
    const refused = answers.filter(({ plan }) => !planSchema.safeParse(plan).success).length;
    const wrong = answers.filter(({ plan, tables: from }) =>
      planIssues(plan, { tables: from, targets: TARGETS }).some(({ level }) => level === 'error'),
    ).length;
    expect({ refused, wrong }).toEqual({ refused: 0, wrong: 0 });
    expect(together.plan.objects.length).toBeGreaterThan(30);
  });
});
