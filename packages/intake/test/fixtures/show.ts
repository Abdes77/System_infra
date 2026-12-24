// Prints the headers and 8 rows of fixture tables, and what is expected only with `--answers`:
//   pnpm exec tsx packages/intake/test/fixtures/show.ts en-01 en-07 [--answers]
import { FIXTURES, toTable } from './index.ts';

const args = process.argv.slice(2);
const answers = args.includes('--answers');
const ids = args.filter((arg) => arg !== '--answers');
const unknown = ids.filter((id) => !FIXTURES.some((fixture) => fixture.id === id));

if (ids.length === 0 || unknown.length > 0) {
  console.error(unknown.length > 0 ? `no table ${unknown.join(', ')}` : 'usage: show.ts <id>…');
  process.exitCode = 1;
} else {
  for (const fixture of FIXTURES.filter((one) => ids.includes(one.id))) {
    const table = toTable(fixture);
    console.log(`\n${fixture.id} "${table.name}", ${table.rows.length} rows`);
    if (answers) console.log(`  type: ${fixture.type}`);
    table.columns.forEach((name, c) => {
      const cells = table.rows.slice(0, 8).map((row) => JSON.stringify(row[c]));
      console.log(`  [${c}] ${JSON.stringify(name)}: ${cells.join(' ')}`);
      if (answers) console.log(`      = ${JSON.stringify(fixture.expect[c])}`);
    });
  }
}
