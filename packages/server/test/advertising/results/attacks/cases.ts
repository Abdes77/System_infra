// The attack cases of advertising results (Q41.1728), written before the code: one JSON file for
// each of its eight points. A test runs a case as `resultAttack('<id>')`, in that literal form; the
// gate reads the calls and compares them with what was really served. The files are frozen: a step
// that finds a case wrong says so and stops.
//
// `given`, `attempt` and `expect` are lists of single facts. `base` holds what is true in every case
// of the file and is not said again. A case of a step without the other tracks gives the input of a
// function as facts `function.member: JSON`, which `factsOf` puts together.
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ATTACK_GROUPS = [
  'consent',
  'twice',
  'wrong-place',
  'leaks',
  'shape',
  'same-person',
  'erasure',
  'lying-platform',
] as const;
export type AttackGroup = (typeof ATTACK_GROUPS)[number];

export interface AttackCase {
  /** `<group>-<n>`. */
  id: string;
  title: string;
  given: string[];
  attempt: string[];
  expect: string[];
  /** The first step that can really run the case. */
  step: string;
}

/** One file. */
export interface AttackFile {
  group: AttackGroup;
  /** Facts that hold in every case of the file; a fact of the case wins. */
  base: string[];
  cases: AttackCase[];
}

export type ResultAttack = AttackCase & Pick<AttackFile, 'group' | 'base'>;

/** `attacks/`, and `attacks-added/`, which the hardening step fills. */
export const ATTACK_FOLDERS: readonly string[] = ['./', '../attacks-added/'].map((folder) =>
  fileURLToPath(new URL(folder, import.meta.url)),
);

/** Every case of the folders, a folder that is not there counting as empty. An id twice throws. */
export function readAttacks(folders: readonly string[] = ATTACK_FOLDERS): ResultAttack[] {
  const found = new Map<string, ResultAttack>();
  for (const folder of folders.filter((one) => existsSync(one))) {
    const names = readdirSync(folder).filter((name) => name.endsWith('.json'));
    for (const name of names.sort()) {
      const file = JSON.parse(readFileSync(`${folder}/${name}`, 'utf8')) as AttackFile;
      for (const one of file.cases) {
        if (found.has(one.id)) throw new Error(`the attack case ${one.id} stands twice (${name})`);
        found.set(one.id, { ...one, group: file.group, base: file.base });
      }
    }
  }
  return [...found.values()];
}

let known: Map<string, ResultAttack> | undefined;

/** The case with this id. With `TADC_ATTACK_LOG` set, the id is added to that file as a line. */
export function resultAttack(id: string): ResultAttack {
  known ??= new Map(readAttacks().map((one) => [one.id, one]));
  const attack = known.get(id);
  if (attack === undefined) throw new Error(`there is no attack case "${id}"`);
  const log = process.env.TADC_ATTACK_LOG;
  if (log) appendFileSync(log, `${id}\n`);
  return attack;
}

/** `<n> x JSON`, joined by ` + `: that many entries, `<n>` inside them the number from 1. */
function jsonOf(text: string): unknown {
  if (!/^\d+ x /.test(text)) return JSON.parse(text);
  const entries: unknown[] = [];
  for (const part of text.split(/ \+ (?=\d+ x )/)) {
    const [, count, one] = /^(\d+) x (.*)$/.exec(part) as RegExpExecArray;
    for (let i = 0; i < Number(count); i += 1) {
      entries.push(JSON.parse((one as string).replaceAll('<n>', String(entries.length + 1))));
    }
  }
  return entries;
}

/**
 * The facts `<name>.<member>: <JSON>` of a case as one object: those of the file, then those of the
 * case, then for a second or later call those of `<name>#2.<member>` and so on over the ones before.
 */
export function factsOf(attack: ResultAttack, name: string, call = 1): Record<string, unknown> {
  const facts: Record<string, unknown> = {};
  for (let n = 1; n <= call; n += 1) {
    const start = n === 1 ? `${name}.` : `${name}#${n}.`;
    for (const fact of [...attack.base, ...attack.given]) {
      const colon = fact.indexOf(': ');
      if (!fact.startsWith(start) || colon < 0) continue;
      const [member, inner] = fact.slice(start.length, colon).split('.') as [string, string?];
      const value = jsonOf(fact.slice(colon + 2));
      facts[member] = inner ? { ...(facts[member] as object), [inner]: value } : value;
    }
  }
  return facts;
}
