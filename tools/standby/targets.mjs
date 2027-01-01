// The hosting targets of a switch-over as data: tools/standby/targets.json, read and checked. What a
// target's fields mean and what the switch does with them is in hosting.mjs, which exports these
// functions too; they are apart so that roles.mjs (`standby:check`) reads the list without an import
// cycle (hosting.mjs > fence.mjs > sync.mjs > roles.mjs).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appRegionProblem } from '../../packages/db/src/regions.ts';
import { REGION } from '../deploy/regions.mjs';
import { StandbyError } from './secrets.mjs';

export const TARGETS_FILE = join(dirname(fileURLToPath(import.meta.url)), 'targets.json');
export const DRIVERS = Object.freeze(['vercel', 'manual', 'local']);

const TARGET_NAME = /^[a-z][a-z0-9-]*$/;
const VARIABLE = /^[A-Z][A-Z0-9_]*$/;
/** `<NAME>_*`: the variable of every tenant database id besides `main`. */
export const WILDCARD = /^([A-Z][A-Z0-9_]*)_\*$/;

/** A refusal of the targets; `why` names variables and targets, never a value. */
export const refuse = (why) =>
  new StandbyError('HOSTING', `the hosting targets are refused: ${why}`);

/** The targets of `path` (default tools/standby/targets.json), checked by `checkTargets`. */
export function readTargets(path = TARGETS_FILE) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw refuse(`${path} cannot be read as JSON`);
  }
  if (!parsed || !Array.isArray(parsed.targets)) throw refuse(`${path} has no list "targets"`);
  return checkTargets(parsed.targets);
}

/** `targets` when each is well formed and named once; else a StandbyError naming what is wrong. */
export function checkTargets(targets) {
  if (!Array.isArray(targets)) throw refuse('they are not a list');
  const seen = new Set();
  for (const t of targets) {
    const name = typeof t?.name === 'string' ? t.name : '';
    if (!TARGET_NAME.test(name)) throw refuse('a target has no name matching ^[a-z][a-z0-9-]*$');
    if (seen.has(name)) throw refuse(`the target "${name}" is listed twice`);
    seen.add(name);
    if (!DRIVERS.includes(t.driver)) {
      throw refuse(`the target "${name}" has no driver of ${DRIVERS.join(', ')}`);
    }
    if (!Array.isArray(t.variables) || t.variables.length === 0) {
      throw refuse(`the target "${name}" has no list of variables`);
    }
    for (const v of t.variables) {
      if (typeof v !== 'string' || !(VARIABLE.test(v) || WILDCARD.test(v))) {
        throw refuse(`the target "${name}" lists a variable that is not an upper-case name`);
      }
    }
    if (t.optional !== undefined && typeof t.optional !== 'boolean') {
      throw refuse(`the target "${name}" has an "optional" that is not true or false`);
    }
    if (t.optionalVariables !== undefined) {
      const groups = t.optionalVariables;
      if (
        !Array.isArray(groups) ||
        !groups.every(
          (g) =>
            Array.isArray(g) &&
            g.length > 0 &&
            // The first names the group in its line, so it is one variable.
            VARIABLE.test(g[0]) &&
            g.every((v) => typeof v === 'string' && (VARIABLE.test(v) || WILDCARD.test(v))),
        )
      ) {
        throw refuse(
          `the target "${name}" has optionalVariables that are not lists of upper-case names`,
        );
      }
    }
    const copies = t.copyVariables;
    if (
      copies !== undefined &&
      (!Array.isArray(copies) ||
        copies.length === 0 ||
        !copies.every((v) => typeof v === 'string' && (VARIABLE.test(v) || WILDCARD.test(v))))
    ) {
      throw refuse(
        `the target "${name}" has copyVariables that are not a list of upper-case names`,
      );
    }
    if (t.optionalVariables !== undefined || copies !== undefined) {
      const all = [...t.variables, ...(t.optionalVariables ?? []).flat(), ...(copies ?? [])];
      if (new Set(all).size !== all.length) {
        throw refuse(`the target "${name}" lists a variable twice`);
      }
    }
    const noAddress = t.healthUrl === undefined && t.driver === 'manual';
    if (!noAddress && (typeof t.healthUrl !== 'string' || !/^https?:\/\/\S+$/.test(t.healthUrl))) {
      throw refuse(`the target "${name}" has no http(s) healthUrl`);
    }
    if (t.project !== undefined && (typeof t.project !== 'string' || !VARIABLE.test(t.project))) {
      throw refuse(`the target "${name}" has a project that is not a variable name`);
    }
    if (t.region !== undefined) {
      const serves = typeof t.region === 'string' && t.region !== '';
      if (!serves || appRegionProblem({ APP_REGION: t.region })) {
        throw refuse(`the target "${name}" has a region without a deployment of its own`);
      }
    }
    if (
      t.hostingRegion !== undefined &&
      (typeof t.hostingRegion !== 'string' || !REGION.test(t.hostingRegion))
    ) {
      throw refuse(`the target "${name}" has a hostingRegion that is not a hosting region`);
    }
    // Without a project only a program that somebody starts by hand (a job worker) may be missing.
    if (t.optional && t.project === undefined && t.driver !== 'manual') {
      throw refuse(`the target "${name}" is optional but names no project`);
    }
  }
  return targets;
}
