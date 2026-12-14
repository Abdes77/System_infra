// The step ids `findings.mjs` takes (TINBS13): a track id made of letters only (`TINB`, `TOB`) is a
// track of the chain, so `TINBS14` and `TOBS02` are step ids, as `--closed TINBS14` needs. Every id
// taken before stays a step id, and an id that names no step of the chain is still refused.

import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isStepId, STEP_ID } from '../findings.mjs';

const root = join(import.meta.dirname, '..', '..', '..');

describe('STEP_ID of findings.mjs', () => {
  it('takes the step ids of letter-only tracks', () => {
    for (const id of ['TINBS14', 'TINBS01', 'TINBS13', 'TOBS02', 'TABCDS123', 'TINBS14a']) {
      expect(STEP_ID.test(id), id).toBe(true);
      expect(isStepId(id), id).toBe(true);
    }
  });

  it('still takes every id it took before', () => {
    for (const id of [
      'P00S01',
      'P00S10',
      'T01S03',
      'T01AS03',
      'T02AS03',
      'TS9S03',
      'TF14S01',
      'T12BS07',
      'T01AS05a',
      'TSEC1S04',
      'TFR1S01',
    ]) {
      expect(STEP_ID.test(id), id).toBe(true);
    }
    expect(isStepId('S089')).toBe(true);
    expect(isStepId('S090')).toBe(true);
  });

  it('refuses what names no step: a bare track, a track without the S of its step, other forms', () => {
    for (const id of [
      'T03',
      'TINB',
      'TINBX14',
      'TINBS',
      'TINBS1',
      'TINBS1234',
      'TABCDES01',
      'TS01',
      'tinbs14',
      'TINBS14A',
      'XINBS14',
      'S091',
      'P0S01',
      ' TINBS14',
      'TINBS14 ',
      '',
    ]) {
      expect(STEP_ID.test(id), id).toBe(false);
      expect(isStepId(id), id).toBe(false);
    }
  });

  it('`--closed` takes TINBS14 as a step id and still refuses TINB', () => {
    const run = (step: string) =>
      spawnSync('node', ['tools/checks/findings.mjs', '--closed', step], {
        cwd: root,
        encoding: 'utf8',
      });
    const refusal = (out: { stdout: string; stderr: string }) =>
      `${out.stdout}${out.stderr}`.includes('--closed needs');
    expect(refusal(run('TINBS14'))).toBe(false);
    const bare = run('TINB');
    expect(bare.status).not.toBe(0);
    expect(refusal(bare)).toBe(true);
  });
});
