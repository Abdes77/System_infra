// Undo of an import is built on a track of its own and comes into the tree later. What load and undo do
// to each other is tried only then (`CONDITION`); until that has run, undo may not open wherever
// imports are on. So whatever undoes an import, a procedure or a job, names a feature that is off for
// every workspace until somebody grants it, and that is about undo alone.
import { contract, eachProcedure, type ProcedureMeta, procedure } from '@erp/api-contract';
import type { FeatureKey } from '@erp/config';
import { registeredJobs } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { BASIC_PLAN, STANDARD_PLAN } from '../../../../tools/seed/platform.mjs';
import { RUN_JOBS } from '../../src/intake/store.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
beforeAll(() => {
  resetJobs();
  registerServerJobs();
});
afterAll(() => {
  resetJobs();
  vi.resetModules();
});

const CONDITION =
  'undo stays off until autobuild/handoff/TIMPS2/S11-undo-over-a-real-load.md has run';

/** A way into the server, with the feature that opens it. */
interface Door {
  name: string;
  feature: string;
}
type Router = Parameters<typeof eachProcedure>[0];

const proceduresOf = (router: Router): Door[] => {
  const doors: Door[] = [];
  eachProcedure(router, (path, built) => {
    const { meta } = (built as unknown as { '~orpc': { meta: ProcedureMeta } })['~orpc'];
    doors.push({ name: path.join('.'), feature: meta.feature });
  });
  return doors;
};

/** Whether it undoes an import, by its name; the job of the runs of kind `undo` does, whatever its name. */
const undoes = (name: string): boolean => /intake/i.test(name) && /undo/i.test(name);

/** A key starts off because no plan the seed writes has it (packages/config/src/features.ts). */
const ON_BY_DEFAULT = new Set([...STANDARD_PLAN.features, ...BASIC_PLAN.features]);

/** What is wrong with the doors through which an import is undone; empty while there is none. */
function openDoors(router: Router, jobs: readonly Door[], undoJob = RUN_JOBS.undo): string[] {
  const undo = [
    ...proceduresOf(router).filter(({ name }) => undoes(name)),
    ...jobs.filter(({ name }) => name === undoJob || undoes(name)),
  ];
  return undo.flatMap(({ name, feature }) => {
    const fault = (why: string) => [`${name} names ${feature}, ${why}: ${CONDITION}`];
    if (feature === 'intake.core') return fault('the key of every import');
    if (ON_BY_DEFAULT.has(feature)) return fault('which is on by default');
    // Another feature's key is off too, until somebody grants it for what it is about.
    return /undo/.test(feature)
      ? []
      : fault('whose name does not say `undo`, so it is the key of something else');
  });
}

/** The jobs of the server, as doors. */
const serverJobs = (): Door[] => registeredJobs().map(({ name, feature }) => ({ name, feature }));

describe('undo of an import', () => {
  it('undo has a key of its own', () => {
    // Else the walk found nothing to judge.
    const names = [...proceduresOf(contract), ...serverJobs()].map(({ name }) => name);
    expect(names).toEqual(expect.arrayContaining(['intake.load.start', 'intake.load']));
    expect(openDoors(contract, serverJobs())).toEqual([]);
  });

  /** The contract of now with a made-up undo in it. */
  const withUndo = (feature: string, place = 'undo') => {
    const start = procedure({ feature: feature as FeatureKey, scope: 'tenant', effect: 'change' })
      .input(z.object({ runId: z.string() }))
      .output(z.object({ runId: z.string() }));
    return { ...contract, intake: { ...contract.intake, [place]: { start } } } as Router;
  };
  const others = () => serverJobs().filter(({ name }) => !undoes(name));

  it('the check lets a made-up undo in only by a key that is off and its own', () => {
    const check = (feature: string, place?: string) =>
      openDoors(withUndo(feature, place), others());
    expect(check('intake.core')).toEqual([
      `intake.undo.start names intake.core, the key of every import: ${CONDITION}`,
    ]);
    expect(check('intake.core', 'loadUndo')).toHaveLength(1);
    expect(check('records.csv')[0]).toContain('on by default');
    expect(check('intake.ai')).toEqual([
      `intake.undo.start names intake.ai, whose name does not say \`undo\`, so it is the key of something else: ${CONDITION}`,
    ]);
    expect(check('intake.undo')).toEqual([]);
  });

  it('the check finds a made-up job too, by its name or as the one of the runs of kind `undo`', () => {
    const own = withUndo('intake.undo');
    const jobs = (name: string, feature: string) => [...others(), { name, feature }];
    expect(openDoors(own, jobs('intake.undo', 'intake.core'))).toEqual([
      `intake.undo names intake.core, the key of every import: ${CONDITION}`,
    ]);
    const back = jobs('intake.take_back', 'intake.core');
    expect(openDoors(own, back, 'intake.take_back')).toHaveLength(1);
    expect(openDoors(own, jobs('intake.undo', 'intake.undo'))).toEqual([]);
  });
});
