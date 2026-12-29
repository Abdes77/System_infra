// The hold mode of `pnpm rehearse:upgrade` (T06BS07a, KPI K4): which migration files of the branch
// `main` does not have are held back from step 1 and applied under load in step 4. `git` is a
// stand-in here; the rehearsal itself runs in `pnpm kpi:k4`.

import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { heldMigrations, ledgerName } from '../upgrade.mjs';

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

const BASE = '3f8d8bec353d4b35e1b6a3f5a8b194b32d8974c3';

/** A `git` stand-in: answers per command, throws for a ref it does not know. */
function git(answers: { bases?: Record<string, string>; added?: string[]; untracked?: string[] }) {
  const calls: string[][] = [];
  const run = (args: string[]): string[] => {
    calls.push(args);
    if (args[0] === 'merge-base') {
      const sha = answers.bases?.[String(args[2])];
      if (!sha) throw new Error(`unknown ref ${args[2]}`);
      return [sha];
    }
    if (args[0] === 'diff') return answers.added ?? [];
    if (args[0] === 'ls-files') return answers.untracked ?? [];
    throw new Error(`unexpected git ${args.join(' ')}`);
  };
  return { run, calls };
}

describe('heldMigrations', () => {
  it('holds the added and the untracked migration files of the branch, sorted, once each', () => {
    const g = git({
      bases: { 'origin/main': BASE },
      added: [
        'packages/db/migrations/platform/0644_billing_notices.sql',
        'packages/db/migrations/platform/0640_billing_plans.sql',
        'packages/db/migrations/README.md',
      ],
      untracked: [
        'packages/db/migrations/platform/0643_billing_trial_signup.sql',
        'packages/db/migrations/platform/0640_billing_plans.sql',
      ],
    });
    expect(heldMigrations(g.run)).toEqual({
      base: BASE,
      files: [
        'packages/db/migrations/platform/0640_billing_plans.sql',
        'packages/db/migrations/platform/0643_billing_trial_signup.sql',
        'packages/db/migrations/platform/0644_billing_notices.sql',
      ],
    });
    expect(g.calls[0]).toEqual(['merge-base', 'HEAD', 'origin/main']);
    expect(g.calls[1]).toEqual([
      'diff',
      '--name-only',
      '--diff-filter=A',
      BASE,
      '--',
      'packages/db/migrations',
    ]);
  });

  it('falls back to main when origin/main is not known', () => {
    const g = git({ bases: { main: BASE }, added: [] });
    expect(heldMigrations(g.run)).toEqual({ base: BASE, files: [] });
    expect(g.calls.slice(0, 2).map((c) => c[2])).toEqual(['origin/main', 'main']);
  });

  it('holds nothing on main itself, or when no base is known', () => {
    expect(heldMigrations(git({ bases: { 'origin/main': BASE } }).run).files).toEqual([]);
    expect(heldMigrations(git({}).run)).toEqual({ base: null, files: [] });
  });

  it('names a held file as the ledger does', () => {
    expect(ledgerName('packages/db/migrations/tenant/0600_change_feed.sql')).toBe(
      'tenant/0600_change_feed.sql',
    );
  });
});
