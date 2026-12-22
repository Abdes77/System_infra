// The groups of cases. A new group is added here and in `test/make-fixtures.ts`.
import type { Case, Group, WrittenCase } from './case.ts';
import * as csv from './csv.ts';
import * as json from './json.ts';
import * as vcard from './vcard.ts';

export const GROUPS = { csv, vcard, json } satisfies Record<string, Group>;

export type GroupName = keyof typeof GROUPS;
export type Side = 'fixed' | 'hostile';
export const SIDES: Side[] = ['fixed', 'hostile'];
export const groupNames = Object.keys(GROUPS) as GroupName[];

export const groupOf = (name: GroupName): Group => GROUPS[name];
export const casesOf = (name: GroupName, side: Side): (Case | WrittenCase)[] => groupOf(name)[side];
