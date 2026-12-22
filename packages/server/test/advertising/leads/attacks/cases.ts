// The attack cases of leads (Q41.1662), written before the code. Each `*.json` file of this folder is
// one group; `page-time.json` belongs to the group `page-proof` and is a table a program can read.
// Cases that are added later stand in `../attacks-added/` in the same form. A test runs a case by its
// literal id, `leadAttack('…')`: the plan's own check looks for exactly that text.
// T1 and T2 are tenants; ids of Pages, forms, accounts and leads are the platform's and made up.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface LeadAttack {
  /** `<group>-<n>`. */
  id: string;
  group: string;
  title: string;
  /** What stands before the attack, one fact per entry. */
  given: string[];
  /** What is done, in this order. */
  attempt: string[];
  /** What must hold afterwards, one check per entry. */
  expect: string[];
  /** The first step of the plan that can run the case. */
  step: string;
}

/** A proof of control over a Page, as Q41.1615 declares it. Instants are ISO text in UTC. */
export interface AttackProof {
  from: string;
  signedFrom: string | null;
  until: string;
}

export type PageTimeVerdict =
  | { verdict: 'take' }
  | { verdict: 'drop'; why: 'clock' | 'before_hold' | 'not_ours' | 'form_not_read' }
  | { verdict: 'hold'; why: 'newer_than_proof' | 'ad_unknown' };

/** A row of `page-time.json`: the input of the judgment and its answer. */
export interface PageTimeAttack extends LeadAttack {
  proofs: AttackProof[];
  /** The lead's own time. */
  at: string;
  now: string;
  form: { ours: boolean; reading: boolean };
  ad: 'ours' | 'foreign' | 'unknown' | 'none';
  verdict: PageTimeVerdict;
  /** The rule of Q41.1615 that gives the verdict. */
  why: string;
}

const here = dirname(fileURLToPath(import.meta.url));
const FOLDERS = [here, join(here, '..', 'attacks-added')];

/** Every case of the folders that exist. An id that stands twice throws. */
export function readAttacks(folders: readonly string[] = FOLDERS): Map<string, LeadAttack> {
  const found = new Map<string, LeadAttack>();
  for (const folder of folders.filter((f) => existsSync(f))) {
    const files = readdirSync(folder).filter((name) => name.endsWith('.json'));
    for (const name of files.sort()) {
      const file = JSON.parse(readFileSync(join(folder, name), 'utf8')) as {
        group: string;
        cases: Omit<LeadAttack, 'group'>[];
      };
      for (const entry of file.cases) {
        if (found.has(entry.id)) throw new Error(`attack case ${entry.id} stands twice`);
        found.set(entry.id, { ...entry, group: file.group });
      }
    }
  }
  return found;
}

const cases = readAttacks();

/** The case with this id; an unknown id throws. */
export function leadAttack(id: string): LeadAttack {
  const found = cases.get(id);
  if (!found) throw new Error(`no attack case "${id}"`);
  return found;
}

/** The same case as a row of `page-time.json`; a case that is none throws. */
export function pageTimeAttack(attack: LeadAttack): PageTimeAttack {
  if (!('proofs' in attack && 'verdict' in attack)) {
    throw new Error(`attack case "${attack.id}" is no row of page-time.json`);
  }
  return attack as PageTimeAttack;
}
