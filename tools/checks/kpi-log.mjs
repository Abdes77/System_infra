// `node tools/checks/kpi-log.mjs <KPI id> [root]`: fails unless docs/KPI_LOG.md has a table row
// whose KPI column is that id. Not in the `pnpm check` list: it needs an argument.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { finish, repoRoot } from './lib.mjs';

const [id, root = repoRoot] = process.argv.slice(2);
if (!id) {
  console.error('usage: node tools/checks/kpi-log.mjs <KPI id> [root]');
  process.exit(1);
}

const file = join(root, 'docs', 'KPI_LOG.md');
const rows = existsSync(file)
  ? readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('|'))
      .map((line) =>
        line
          .split('|')
          .slice(1, -1)
          .map((cell) => cell.trim()),
      )
  : [];
// Columns: date, step, KPI, reading, note.
const found = rows.some((cells) => cells[2] === id);
finish('kpi-log', found ? [] : [`docs/KPI_LOG.md has no row for ${id}`], `row for ${id}`);
