// The runbook and the meter of the AI use (track T06D, review of the merge of main): what was
// reported to Stripe is kept in `platform.meter_reports`, so every way of putting an older platform
// database into service must send the operator to the repair of those rows before cron runs again;
// else the job sends events under identifiers Stripe has already taken, and use is lost or billed
// twice. Main has three such ways: the restore of a backup, the nightly copy at another host and
// the switch to the standby after a lost region.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const text = readFileSync(new URL('../../../../docs/RUNBOOK.md', import.meta.url), 'utf8');

/** The body of the section with exactly this `## ` title. */
function section(title: string): string {
  const found = text
    .split(/^## /m)
    .slice(1)
    .filter((s) => s.slice(0, s.indexOf('\n')).trim() === title);
  expect(found, `sections titled "${title}"`).toHaveLength(1);
  return (found[0] as string).slice(title.length);
}

const REPAIR = 'After a restore of the platform database';
const METER = 'Billed AI use beyond the allowance';
const WAYS = [
  'Restore a backup or a point in time',
  'Come back at another host from the nightly copy',
  'Switch to the standby (lost region)',
];

describe('the runbook: an older platform database and the meter', () => {
  it.each(WAYS)(
    '"%s" sends the operator to the repair of the meter, with cron off first',
    (way) => {
      // One paragraph that names the limit, the cron and the repair, before the steps go on.
      const paragraph = section(way)
        .split(/\n\s*\n/)
        .find((p) => p.includes('`ai.overage`'));
      expect(paragraph, `a paragraph about \`ai.overage\` in "${way}"`).toBeDefined();
      const said = (paragraph as string).replace(/\s+/g, ' ');
      expect(said).toContain(`"${REPAIR}"`);
      expect(said).toContain(`"${METER}"`);
      expect(said).toMatch(/cron off before step \d/);
      expect(said).toMatch(/lost or billed twice/);
    },
  );

  it('the repair names every such way, and stands in the section of the meter', () => {
    const meter = section(METER);
    const at = meter.indexOf(`**${REPAIR}**`);
    expect(at).toBeGreaterThan(-1);
    const head = meter
      .slice(at)
      .split(/\n\s*\n/)[0]
      ?.replace(/\s+/g, ' ');
    for (const way of WAYS) expect(head).toContain(`"${way}"`);
  });

  it('a step it names exists in the section that names it', () => {
    for (const way of WAYS) {
      const body = section(way);
      const step = /cron off before step (\d+)/.exec(body.replace(/\s+/g, ' '))?.[1];
      expect(body, `step ${step} of "${way}"`).toMatch(new RegExp(`^${step}\\. `, 'm'));
    }
  });
});
